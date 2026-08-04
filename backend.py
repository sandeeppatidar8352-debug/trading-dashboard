import os
import json
import logging
import threading
import time
import requests
from flask import Flask, request, jsonify, redirect
from flask_cors import CORS
from kiteconnect import KiteConnect
import yfinance as yf
import datetime

app = Flask(__name__, static_folder=".", static_url_path="")
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0
# Enable CORS for file:// local loading and localhost development
CORS(app, resources={r"/api/*": {"origins": "*"}})

@app.after_request
def add_header(response):
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    return response

@app.route("/")
def serve_index():
    return app.send_static_file("index.html")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("SandeepsTradeBackend")

CREDENTIALS_FILE = os.path.join(os.path.dirname(__file__), "credentials.json")

def load_credentials():
    if os.path.exists(CREDENTIALS_FILE):
        try:
            with open(CREDENTIALS_FILE, "r") as f:
                return json.load(f)
        except Exception as e:
            logger.error(f"Error loading credentials: {e}")
    return {}

def save_credentials(data):
    try:
        with open(CREDENTIALS_FILE, "w") as f:
            json.dump(data, f, indent=4)
        return True
    except Exception as e:
        logger.error(f"Error saving credentials: {e}")
        return False

def send_telegram_notification(message):
    creds = load_credentials()
    
    # Telegram Alert
    telegram_token = creds.get("telegram_token")
    telegram_chat_id = creds.get("telegram_chat_id")
    if not telegram_token or not telegram_chat_id:
        return False, "Telegram Token or Chat ID not configured in dashboard."
        
    try:
        url = f"https://api.telegram.org/bot{telegram_token}/sendMessage"
        payload = {
            "chat_id": telegram_chat_id,
            "text": message,
            "parse_mode": "HTML"
        }
        res = requests.post(url, json=payload, timeout=10)
        if res.status_code == 200:
            logger.info("Telegram notification sent successfully!")
            return True, "Notification sent successfully!"
        else:
            try:
                err_desc = res.json().get("description", "Unknown error")
            except Exception:
                err_desc = res.text
            logger.error(f"Telegram API returned error: {err_desc}")
            return False, f"Telegram API error: {err_desc}"
    except Exception as e:
        logger.error(f"Error sending Telegram notification: {e}")
        return False, f"Network error: {str(e)}"

# Initialize Kite Client
def get_kite_client():
    creds = load_credentials()
    api_key = creds.get("api_key")
    access_token = creds.get("access_token")
    
    if not api_key:
        return None
        
    kite = KiteConnect(api_key=api_key)
    if access_token:
        kite.set_access_token(access_token)
    return kite

@app.route("/", methods=["GET"])
def root_index():
    request_token = request.args.get("request_token")
    if request_token:
        # Defensive catch: user registered http://127.0.0.1:5000/ instead of /api/callback
        return redirect(f"/api/callback?request_token={request_token}")
    return app.send_static_file("index.html")

@app.route("/api/config-status", methods=["GET"])
def config_status():
    creds = load_credentials()
    return jsonify({
        "configured": "api_key" in creds and "api_secret" in creds,
        "authenticated": "access_token" in creds,
        "api_key": creds.get("api_key", ""),
        "telegram_token": creds.get("telegram_token", ""),
        "telegram_chat_id": creds.get("telegram_chat_id", "")
    })

@app.route("/api/config", methods=["POST"])
def save_config():
    data = request.json
    api_key = data.get("api_key")
    api_secret = data.get("api_secret")
    telegram_token = data.get("telegram_token", "")
    telegram_chat_id = data.get("telegram_chat_id", "")
    
    if not api_key and not telegram_token:
        return jsonify({"success": False, "error": "At least one configuration (Kite or Telegram) is required."}), 400
        
    creds = load_credentials()
    creds["api_key"] = api_key or ""
    creds["api_secret"] = api_secret or ""
    creds["telegram_token"] = telegram_token
    creds["telegram_chat_id"] = telegram_chat_id
    
    # Clear access token if api_key changed/cleared
    if not api_key:
        creds.pop("access_token", None)
    
    if save_credentials(creds):
        return jsonify({"success": True})
    else:
        return jsonify({"success": False, "error": "Failed to save configuration"}), 500

SECURITY_PIN = "1283"

@app.route("/api/verify-pin", methods=["POST"])
def verify_pin():
    data = request.json or {}
    pin = str(data.get("pin", "")).strip()
    if pin == SECURITY_PIN:
        return jsonify({"success": True, "message": "PIN verified successfully!"})
    return jsonify({"success": False, "error": "Incorrect Security PIN. Access Denied."}), 401

@app.route("/api/test-telegram", methods=["POST"])
def test_telegram():
    success, msg = send_telegram_notification("🔔 <b>Sandeeps Trade Alert Bot</b> is successfully connected to your phone!")
    return jsonify({"success": success, "message": msg})

@app.route("/api/login", methods=["GET"])
def login():
    creds = load_credentials()
    api_key = creds.get("api_key")
    if not api_key:
        return jsonify({"error": "Zerodha API credentials not configured. Please save API Key first."}), 400
        
    kite = KiteConnect(api_key=api_key)
    login_url = kite.login_url()
    return jsonify({"login_url": login_url})

@app.route("/api/callback", methods=["GET"])
def callback():
    request_token = request.args.get("request_token")
    if not request_token:
        return jsonify({"error": "Request token not found in callback"}), 400
        
    creds = load_credentials()
    api_key = creds.get("api_key")
    api_secret = creds.get("api_secret")
    
    if not api_key or not api_secret:
        return jsonify({"error": "API configurations missing"}), 400
        
    try:
        kite = KiteConnect(api_key=api_key)
        session = kite.generate_session(request_token, api_secret=api_secret)
        
        creds["access_token"] = session["access_token"]
        save_credentials(creds)
        
        # Trigger background ticker sync dynamically
        kite.set_access_token(session["access_token"])
        threading.Thread(target=sync_zerodha_tickers, args=(kite,), daemon=True).start()
        
        # Redirect back to the local index.html frontend file
        return """
        <html>
          <head>
            <title>Authentication Successful</title>
            <style>
              body {
                background-color: #06121e;
                color: #e2e8f0;
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                display: flex;
                flex-direction: column;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
              }
              .box {
                background: #091a2e;
                border: 1px solid #10b981;
                border-radius: 12px;
                padding: 2.5rem;
                text-align: center;
                box-shadow: 0 10px 25px rgba(16, 185, 129, 0.1);
              }
              h2 { color: #10b981; margin-top: 0; }
              .spinner {
                border: 3px solid #1e293b;
                border-top: 3px solid #10b981;
                border-radius: 50%;
                width: 30px;
                height: 30px;
                animation: spin 1s linear infinite;
                margin: 1.5rem auto;
              }
              @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
              }
            </style>
          </head>
          <body>
            <div class="box">
              <h2>Kite Authenticated Successfully!</h2>
              <p>Your session is active. Redirecting you back to Sandeeps Trade...</p>
              <div class="spinner"></div>
            </div>
            <script>
              setTimeout(function() {
                window.location.href = "/";
              }, 2000);
            </script>
          </body>
        </html>
        """
    except Exception as e:
        logger.error(f"Error generating session: {e}")
        return f"""
        <html>
          <head>
            <title>Authentication Failed</title>
            <style>
              body {{
                background-color: #06121e;
                color: #e2e8f0;
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                display: flex;
                flex-direction: column;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
              }}
              .box {{
                background: #091a2e;
                border: 1px solid #ef4444;
                border-radius: 12px;
                padding: 2.5rem;
                text-align: center;
                max-width: 480px;
                box-shadow: 0 10px 25px rgba(239, 68, 68, 0.1);
              }}
              h2 {{ color: #ef4444; margin-top: 0; }}
              .error-msg {{
                background: hsla(0, 95%, 55%, 0.1);
                border: 1px solid #ef4444;
                padding: 0.75rem;
                border-radius: 6px;
                font-family: monospace;
                font-size: 0.85rem;
                margin: 1rem 0;
                word-break: break-all;
              }}
              .btn {{
                background: #64748b;
                color: white;
                border: none;
                padding: 0.5rem 1rem;
                border-radius: 4px;
                cursor: pointer;
                text-decoration: none;
                font-size: 0.9rem;
                display: inline-block;
                margin-top: 1rem;
              }}
            </style>
          </head>
          <body>
            <div class="box">
              <h2>Zerodha Authentication Failed</h2>
              <p>The backend encountered an error while generating your Kite Connect session token:</p>
              <div class="error-msg">{str(e)}</div>
              <p>Please double-check that your <strong>API Secret</strong> and <strong>API Key</strong> are correct and haven't expired, then try again.</p>
              <a href="/" class="btn">Back to Dashboard</a>
            </div>
          </body>
        </html>
        """

# Symbol search autocomplete proxy (Yahoo Finance query API)
@app.route("/api/market/search", methods=["GET"])
def market_search():
    import requests
    query = request.args.get("q", "").strip()
    if not query:
        return jsonify([])
    try:
        url = f"https://query2.finance.yahoo.com/v1/finance/search?q={query}&quotesCount=30&newsCount=0"
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36"
        }
        res = requests.get(url, headers=headers, timeout=3)
        if not res.ok:
            return jsonify([])
        data = res.json()
        results = []
        for quote in data.get("quotes", []):
            symbol = quote.get("symbol", "")
            if symbol.endswith(".NS"):
                clean_symbol = symbol.replace(".NS", "")
                results.append({
                    "symbol": clean_symbol,
                    "name": quote.get("shortname", quote.get("longname", clean_symbol))
                })
        return jsonify(results)
    except Exception as e:
        logger.error(f"Error in autocomplete search: {e}")
        return jsonify([])

# yfinance historical proxy
@app.route("/api/market/history", methods=["GET"])
def market_history():
    symbol = request.args.get("symbol", "RELIANCE")
    interval = request.args.get("interval", "5m")
    
    # Map intervals to valid Yahoo Finance periods to prevent API limits
    period_map = {
        "1m": "1d",
        "5m": "5d",
        "15m": "5d",
        "60m": "1mo",
        "1d": "3mo"
    }
    period = period_map.get(interval, "5d")
    
    # Yahoo Finance format for Indian stocks traded on NSE: SYMBOL.NS
    yf_symbol = f"{symbol}.NS"
    
    try:
        ticker = yf.Ticker(yf_symbol)
        df = ticker.history(period=period, interval=interval)
        
        if df.empty:
            return jsonify({"error": "No historical data found for symbol"}), 404
            
        candles = []
        for index, row in df.iterrows():
            candles.append({
                # Convert timestamp index to epoch milliseconds
                "time": int(index.timestamp() * 1000),
                "open": float(row["Open"]),
                "high": float(row["High"]),
                "low": float(row["Low"]),
                "close": float(row["Close"]),
                "volume": int(row["Volume"])
            })
            
        return jsonify(candles)
    except Exception as e:
        logger.error(f"Error fetching yfinance history: {e}")
        return jsonify({"error": str(e)}), 500

# Nifty 50 Points status proxy
@app.route("/api/market/nifty", methods=["GET"])
def get_nifty_status():
    try:
        ticker = yf.Ticker("^NSEI")
        df = ticker.history(period="2d")
        if len(df) >= 2:
            prev_close = float(df.iloc[-2]["Close"])
            current = float(df.iloc[-1]["Close"])
            change_points = current - prev_close
            return jsonify({
                "price": current,
                "change": change_points,
                "prev_close": prev_close
            })
        elif len(df) == 1:
            current = float(df.iloc[-1]["Close"])
            return jsonify({
                "price": current,
                "change": 0.0,
                "prev_close": current
            })
        else:
            return jsonify({"price": 0.0, "change": 0.0, "prev_close": 0.0})
    except Exception as e:
        logger.error(f"Error fetching Nifty points: {e}")
        return jsonify({"error": str(e)}), 500

# Zerodha LTP Fetch (Real-Time Price proxy)
@app.route("/api/market/ltp", methods=["GET"])
def market_ltp():
    symbol = request.args.get("symbol", "NSE:RELIANCE")
    
    kite = get_kite_client()
    if not kite:
        return jsonify({"error": "Kite client not initialized. Authenticate first."}), 401
        
    try:
        ltp_data = kite.ltp([symbol])
        if symbol in ltp_data:
            return jsonify({
                "symbol": symbol,
                "price": float(ltp_data[symbol]["last_price"])
            })
        else:
            return jsonify({"error": "Symbol not found in LTP results"}), 404
    except Exception as e:
        logger.error(f"Error fetching LTP from Zerodha: {e}")
        return jsonify({"error": str(e)}), 500

# Zerodha Account Profile
@app.route("/api/profile", methods=["GET"])
def get_profile():
    kite = get_kite_client()
    if not kite:
        return jsonify({"error": "Kite client not initialized. Authenticate first."}), 401
    try:
        profile = kite.profile()
        margins = kite.margins()
        equity_cash = margins.get("equity", {}).get("net", 0.0)
        
        return jsonify({
            "user_id": profile.get("user_id", ""),
            "user_name": profile.get("user_name", ""),
            "user_type": profile.get("user_type", ""),
            "email": profile.get("email", ""),
            "broker": profile.get("broker", ""),
            "cash": equity_cash
        })
    except Exception as e:
        logger.error(f"Error fetching profile: {e}")
        return jsonify({"error": str(e)}), 500

# Zerodha Account and Portfolio State
@app.route("/api/portfolio", methods=["GET"])
def get_portfolio():
    kite = get_kite_client()
    if not kite:
        return jsonify({"error": "Kite client not initialized. Authenticate first."}), 401
        
    try:
        # 1. Fetch Margins (Available cash)
        margins = kite.margins()
        # Default to equity cash
        equity_cash = margins.get("equity", {}).get("net", 0.0)
        
        # 2. Fetch Holdings
        holdings_raw = kite.holdings()
        holdings = {}
        for h in holdings_raw:
            holdings[h["tradingsymbol"]] = {
                "quantity": int(h["quantity"] + h["t1_quantity"]), # Include T1 holding
                "averageBuyPrice": float(h["average_price"]),
                "lastPrice": float(h["last_price"])
            }
            
        # 3. Fetch Positions
        positions_raw = kite.positions().get("net", [])
        positions = []
        for p in positions_raw:
            positions.append({
                "symbol": p["tradingsymbol"],
                "qty": int(p["quantity"]),
                "avgBuy": float(p["average_price"]),
                "ltp": float(p["last_price"]),
                "pnl": float(p["pnl"])
            })
            
        return jsonify({
            "cash": equity_cash,
            "holdings": holdings,
            "positions": positions
        })
    except Exception as e:
        logger.error(f"Error fetching portfolio from Zerodha: {e}")
        return jsonify({"error": str(e)}), 500

# Place Order on Zerodha
@app.route("/api/order", methods=["POST"])
def place_order():
    kite = get_kite_client()
    if not kite:
        return jsonify({"error": "Kite client not initialized. Authenticate first."}), 401
        
    data = request.json
    symbol = data.get("symbol", "RELIANCE")
    action = data.get("action", "BUY") # BUY or SELL
    qty = int(data.get("qty", 1))
    product = data.get("product", "CNC") # CNC or MIS
    stoploss = data.get("stoploss") # float, optional stoploss trigger price
    
    transaction_type = kite.TRANSACTION_TYPE_BUY if action.upper() == "BUY" else kite.TRANSACTION_TYPE_SELL
    product_type = kite.PRODUCT_CNC if product.upper() == "CNC" else kite.PRODUCT_MIS
    
    try:
        order_id = kite.place_order(
            variety=kite.VARIETY_REGULAR,
            exchange=kite.EXCHANGE_NSE,
            tradingsymbol=symbol,
            transaction_type=transaction_type,
            quantity=qty,
            product=product_type,
            order_type=kite.ORDER_TYPE_MARKET,
            validity=kite.VALIDITY_DAY
        )
        
        sl_order_id = None
        sl_error = None
        if stoploss is not None:
            try:
                # Opposite action to protect the position
                sl_transaction_type = kite.TRANSACTION_TYPE_SELL if action.upper() == "BUY" else kite.TRANSACTION_TYPE_BUY
                
                # SL-M order placement (Stoploss Market)
                sl_order_id = kite.place_order(
                    variety=kite.VARIETY_REGULAR,
                    exchange=kite.EXCHANGE_NSE,
                    tradingsymbol=symbol,
                    transaction_type=sl_transaction_type,
                    quantity=qty,
                    product=product_type,
                    order_type="SL-M",
                    trigger_price=float(stoploss),
                    validity=kite.VALIDITY_DAY
                )
            except Exception as sle:
                logger.error(f"Error placing companion Stop Loss order: {sle}")
        # Send Telegram alert for the placed order!
        if signal.get("action") in ["BUY", "SELL"]:
            send_telegram_notification(f"🚀 Sandeeps Trade Order Placed! Action: {action}, Symbol: {symbol}, Qty: {qty}. Stop Loss: ₹{stoploss or 'None'}")

        return jsonify({
            "success": True,
            "order_id": order_id,
            "sl_order_id": sl_order_id,
            "sl_error": sl_error
        })
    except Exception as e:
        logger.error(f"Error placing order on Zerodha: {e}")
        return jsonify({"success": False, "error": str(e)}), 500

# Market Scanner State
scanned_signals = []
scanner_lock = threading.Lock()

def sync_zerodha_tickers(kite):
    try:
        logger.info("Syncing all NSE equities listed on Zerodha...")
        instruments = kite.instruments("NSE")
        equities = []
        for inst in instruments:
            symbol = inst.get("tradingsymbol", "")
            # Filter for standard tradeable equities: segment NSE, instrument_type EQ, no hyphens or spaces
            if inst.get("instrument_type") == "EQ" and inst.get("segment") == "NSE":
                if "-" not in symbol and " " not in symbol:
                    equities.append(symbol)
        
        equities = sorted(list(set(equities)))
        if len(equities) > 100:
            tickers_file = os.path.join(os.path.dirname(__file__), "tickers.json")
            with open(tickers_file, "w") as f:
                json.dump(equities, f, indent=4)
            logger.info(f"Successfully synced {len(equities)} Zerodha NSE tickers to tickers.json")
            return True
    except Exception as e:
        logger.error(f"Failed to sync Zerodha tickers: {e}")
    return False

def load_scanner_tickers():
    tickers_file = os.path.join(os.path.dirname(__file__), "tickers.json")
    if os.path.exists(tickers_file):
        try:
            with open(tickers_file, "r") as f:
                return json.load(f)
        except Exception as e:
            logger.error(f"Error loading tickers.json: {e}")
    # Fallback tickers
    return ["SBIN", "RELIANCE", "TCS", "INFY", "HDFCBANK", "ICICIBANK"]

def get_yesterday_details(df):
    dates = df.index.date
    unique_dates = sorted(list(set(dates)))
    if len(unique_dates) < 2:
        return "NEUTRAL", 0.0
    yesterday_date = unique_dates[-2]
    yesterday_df = df[df.index.date == yesterday_date]
    if len(yesterday_df) == 0:
        return "NEUTRAL", 0.0
    open_val = float(yesterday_df.iloc[0]["Open"])
    close_val = float(yesterday_df.iloc[-1]["Close"])
    gain_pct = ((close_val - open_val) / open_val) * 100
    trend = "BULLISH" if close_val > open_val else ("BEARISH" if close_val < open_val else "NEUTRAL")
    return trend, gain_pct

def check_market_structure(df):
    highs = df["High"].tail(16).tolist()
    lows = df["Low"].tail(16).tolist()
    if len(highs) < 16:
        return True, True
    first_h = max(highs[:8])
    second_h = max(highs[8:])
    first_l = min(lows[:8])
    second_l = min(lows[8:])
    
    is_hh_hl = (second_h >= first_h) and (second_l >= first_l)
    is_lh_ll = (second_h <= first_h) and (second_l <= first_l)
    return is_hh_hl, is_lh_ll

# Cache to persist active signals to prevent flickering/noise
active_signals_cache = {}

def validate_cached_signal(symbol, current_price):
    sig = active_signals_cache.get(symbol)
    if not sig:
        return None
        
    action = sig.get("action")
    stoploss = sig.get("stoploss")
    target = sig.get("target")
    
    # Check invalidation conditions
    if action == "BUY":
        if current_price <= stoploss:
            logger.info(f"Signal cache: {symbol} BUY signal invalidated (Price ₹{current_price} hit SL ₹{stoploss})")
            active_signals_cache.pop(symbol, None)
            return None
        if current_price >= target:
            logger.info(f"Signal cache: {symbol} BUY signal completed (Price ₹{current_price} hit Target ₹{target})")
            active_signals_cache.pop(symbol, None)
            return None
        # Must still be within range entry boundary
        range_high = sig.get("range_high")
        if range_high and current_price > range_high * 1.07:
            logger.info(f"Signal cache: {symbol} BUY signal expired (Price ₹{current_price} drifted too far from range_high)")
            active_signals_cache.pop(symbol, None)
            return None
            
    elif action == "SELL":
        if current_price >= stoploss:
            logger.info(f"Signal cache: {symbol} SELL signal invalidated (Price ₹{current_price} hit SL ₹{stoploss})")
            active_signals_cache.pop(symbol, None)
            return None
        if current_price <= target:
            logger.info(f"Signal cache: {symbol} SELL signal completed (Price ₹{current_price} hit Target ₹{target})")
            active_signals_cache.pop(symbol, None)
            return None
        # Must still be within range entry boundary
        range_low = sig.get("range_low")
        if range_low and current_price < range_low * 0.93:
            logger.info(f"Signal cache: {symbol} SELL signal expired (Price ₹{current_price} drifted too far from range_low)")
            active_signals_cache.pop(symbol, None)
            return None
            
    return sig

def check_high_wicks(df):
    tail_df = df.tail(15)
    total_candle = (tail_df["High"] - tail_df["Low"])
    body = (tail_df["Close"] - tail_df["Open"]).abs()
    wicks = total_candle - body
    
    total_candle_sum = total_candle.sum()
    if total_candle_sum == 0:
        return False
        
    avg_wick_pct = (wicks.sum() / total_candle_sum) * 100
    # Exclude if wicks constitute more than 55% of the total candle height (High wicks / SL hit machine)
    return avg_wick_pct > 55.0

def check_breakout_days_limit(df, action):
    dates = df.index.date
    unique_dates = sorted(list(set(dates)))
    if len(unique_dates) < 4:
        return True # Not enough daily history, proceed
        
    daily_closes = []
    for d in unique_dates[-4:]:
        day_slice = df[df.index.date == d]
        if len(day_slice) > 0:
            daily_closes.append(day_slice["Close"].iloc[-1])
        
    if len(daily_closes) < 4:
        return True
        
    gains = []
    for i in range(1, len(daily_closes)):
        gains.append(((daily_closes[i] - daily_closes[i-1]) / daily_closes[i-1]) * 100)
        
    if action == "BUY":
        # If the last 3 days were consecutive strong positive return days, avoid profit booking
        if all(g > 1.2 for g in gains[-3:]):
            return False
    elif action == "SELL":
        # If the last 3 days were consecutive strong negative return days, avoid recovery dump
        if all(g < -1.2 for g in gains[-3:]):
            return False
            
    return True

# Cache for daily EMAs: symbol -> {"ema50": float, "ema100": float, "ema200": float}
daily_ema_cache = {}

def get_daily_emas(symbol):
    if symbol in daily_ema_cache:
        return daily_ema_cache[symbol]
        
    ns_symbol = f"{symbol}.NS"
    try:
        # Download 2 years of daily data to calculate EMAs
        df_daily = yf.Ticker(ns_symbol).history(period="2y", interval="1d")
        if len(df_daily) >= 200:
            # Calculate Exponential Moving Averages
            ema50_series = df_daily["Close"].ewm(span=50, adjust=False).mean()
            ema100_series = df_daily["Close"].ewm(span=100, adjust=False).mean()
            ema200_series = df_daily["Close"].ewm(span=200, adjust=False).mean()
            
            emas = {
                "ema50": round(float(ema50_series.iloc[-1]), 2),
                "ema100": round(float(ema100_series.iloc[-1]), 2),
                "ema200": round(float(ema200_series.iloc[-1]), 2)
            }
            daily_ema_cache[symbol] = emas
            logger.info(f"Calculated Daily EMAs for {symbol}: 50={emas['ema50']}, 100={emas['ema100']}, 200={emas['ema200']}")
            return emas
    except Exception as e:
        logger.error(f"Failed to calculate daily EMAs for {symbol}: {e}")
def find_chart_targets_buy(df, current_price, range_high, range_low):
    range_height = range_high - range_low
    try:
        # Resample 15m candles to 30m, 1h, and 4h timeframes
        try:
            df_30m = df.resample('30min').agg({'Open':'first','High':'max','Low':'min','Close':'last'}).dropna()
            df_1h = df.resample('1h').agg({'Open':'first','High':'max','Low':'min','Close':'last'}).dropna()
            df_4h = df.resample('4h').agg({'Open':'first','High':'max','Low':'min','Close':'last'}).dropna()
        except Exception:
            df_30m, df_1h, df_4h = df, df, df

        # 1. Target 1: 30-min Candle Resistance Level
        t1_candidates = [float(r["High"]) for _, r in df_30m.iterrows() if float(r["High"]) > current_price * 1.001]
        if t1_candidates:
            t1 = min(t1_candidates)
        else:
            t1 = current_price + (range_height * 0.8)

        # 2. Target 2: 1-hour Candle Resistance Level
        t2_candidates = [float(r["High"]) for _, r in df_1h.iterrows() if float(r["High"]) > t1 * 1.001]
        if t2_candidates:
            t2 = min(t2_candidates)
        else:
            t2 = t1 + (range_height * 0.8)

        # 3. Target 3: 4-hour Candle Resistance Level (kept close & achievable)
        t3_candidates = [float(r["High"]) for _, r in df_4h.iterrows() if float(r["High"]) > t2 * 1.001]
        if t3_candidates:
            t3 = min(t3_candidates)
        else:
            t3 = t2 + (range_height * 0.8)

        return round(float(t1), 2), round(float(t2), 2), round(float(t3), 2)
    except Exception:
        t1 = round(current_price + (range_height * 0.8), 2)
        t2 = round(current_price + (range_height * 1.5), 2)
        t3 = round(current_price + (range_height * 2.2), 2)
        return t1, t2, t3

def find_chart_targets_sell(df, current_price, range_high, range_low):
    range_height = range_high - range_low
    try:
        # Resample 15m candles to 30m, 1h, and 4h timeframes
        try:
            df_30m = df.resample('30min').agg({'Open':'first','High':'max','Low':'min','Close':'last'}).dropna()
            df_1h = df.resample('1h').agg({'Open':'first','High':'max','Low':'min','Close':'last'}).dropna()
            df_4h = df.resample('4h').agg({'Open':'first','High':'max','Low':'min','Close':'last'}).dropna()
        except Exception:
            df_30m, df_1h, df_4h = df, df, df

        # 1. Target 1: 30-min Candle Support Level
        t1_candidates = [float(r["Low"]) for _, r in df_30m.iterrows() if float(r["Low"]) < current_price * 0.999]
        if t1_candidates:
            t1 = max(t1_candidates)
        else:
            t1 = current_price - (range_height * 0.8)

        # 2. Target 2: 1-hour Candle Support Level
        t2_candidates = [float(r["Low"]) for _, r in df_1h.iterrows() if float(r["Low"]) < t1 * 0.999]
        if t2_candidates:
            t2 = max(t2_candidates)
        else:
            t2 = t1 - (range_height * 0.8)

        # 3. Target 3: 4-hour Candle Support Level (kept close & achievable)
        t3_candidates = [float(r["Low"]) for _, r in df_4h.iterrows() if float(r["Low"]) < t2 * 0.999]
        if t3_candidates:
            t3 = max(t3_candidates)
        else:
            t3 = t2 - (range_height * 0.8)

        return round(float(t1), 2), round(float(t2), 2), round(float(t3), 2)
    except Exception:
        t1 = round(current_price - (range_height * 0.8), 2)
        t2 = round(current_price - (range_height * 1.5), 2)
        t3 = round(current_price - (range_height * 2.2), 2)
        return t1, t2, t3

def calculate_rsi(series, period=14):
    delta = series.diff()
    gain = (delta.where(delta > 0, 0)).rolling(window=period).mean()
    loss = (-delta.where(delta < 0, 0)).rolling(window=period).mean()
    return 100 - (100 / (1 + rs))

def get_warning_sign_details(symbol, df):
    if len(df) < 20:
        return {"triggers": [], "count": 0, "status": "SAFE", "res_level": 0.0}

    current_price = float(df.iloc[-1]["Close"])
    tail_15 = df.tail(15)
    warning_triggers = []
    
    # 1. Long upper wicks near resistance (Rejection Wicks)
    last_candle = tail_15.iloc[-1]
    last_close = float(last_candle["Close"])
    last_open = float(last_candle["Open"])
    last_high = float(last_candle["High"])
    last_low = float(last_candle["Low"])
    last_body = abs(last_close - last_open)
    last_upper_wick = last_high - max(last_close, last_open)
    
    if last_upper_wick >= max(last_body * 1.8, current_price * 0.0035):
        warning_triggers.append("Long upper wick rejection near resistance")

    # 2. High volume with little price progress (Selling into strength / Churning)
    avg_volume = float(tail_15["Volume"].mean())
    last_volume = float(last_candle["Volume"])
    candle_range_pct = (last_high - last_low) / last_low * 100 if last_low > 0 else 1.0
    if last_volume >= avg_volume * 1.6 and candle_range_pct < 0.65:
        warning_triggers.append("High volume with narrow price progress (Selling into strength)")

    # 3. Lower Highs & Breakdown of first Higher Low
    highs = [float(h) for h in tail_15["High"].tolist()]
    lows = [float(l) for l in tail_15["Low"].tolist()]
    if len(highs) >= 6:
        recent_max_high = max(highs[-6:-2])
        latest_high = max(highs[-2:])
        first_higher_low = min(lows[-6:-2])
        if latest_high < recent_max_high and last_close < first_higher_low:
            warning_triggers.append("Breakdown of first Higher Low & Lower Highs forming")

    # 4. Bearish Reversal Candles (Shooting Star / Bearish Engulfing)
    prev_candle = tail_15.iloc[-2]
    prev_close = float(prev_candle["Close"])
    prev_open = float(prev_candle["Open"])
    is_engulfing = (prev_close > prev_open and last_close < last_open and last_open >= prev_close and last_close <= prev_open)
    is_shooting_star = (last_upper_wick >= max(last_body * 2.2, current_price * 0.004))
    if is_engulfing or is_shooting_star:
        c_name = "Bearish Engulfing" if is_engulfing else "Shooting Star"
        warning_triggers.append(f"Bearish reversal candle ({c_name}) after rally")

    # 5. Repeated Rejection at Resistance Level
    res_level = max(highs)
    rejection_count = sum(1 for h in highs if res_level * 0.997 <= h <= res_level)
    if rejection_count >= 2 and last_close < res_level * 0.996:
        warning_triggers.append(f"Repeated rejection ({rejection_count}x) at resistance level ₹{res_level:.2f}")

    # 6. RSI Bearish Divergence
    if len(df) >= 30:
        try:
            rsi_series = calculate_rsi(df["Close"])
            price_peak1 = float(df["High"].iloc[-15:-5].max())
            rsi_peak1 = float(rsi_series.iloc[-15:-5].max())
            price_peak2 = float(df["High"].iloc[-5:].max())
            rsi_peak2 = float(rsi_series.iloc[-5:].max())
            if price_peak2 > price_peak1 and rsi_peak2 < rsi_peak1 - 2.5:
                warning_triggers.append("RSI Bearish Divergence (Price higher high, RSI lower high)")
        except Exception:
            pass

    status = "SAFE"
    if len(warning_triggers) >= 4:
        status = "HIGH WARNING"
    elif len(warning_triggers) >= 2:
        status = "MODERATE WARNING"
    elif len(warning_triggers) == 1:
        status = "MILD WARNING"

    return {
        "triggers": warning_triggers,
        "count": len(warning_triggers),
        "status": status,
        "res_level": round(res_level, 2)
    }

def scan_warning_sign_strategy(symbol, df, force_all_directions=False):
    if len(df) < 20:
        return None

    current_price = float(df.iloc[-1]["Close"])

    stock_gain = 5.0 # default safe gain fallback inside filter range
    try:
        if hasattr(df.index, 'date'):
            dates = df.index.date
            unique_dates = sorted(list(set(dates)))
            if len(unique_dates) >= 2:
                yesterday_close = float(df.iloc[0]["Close"])
                sub_df = df[df.index.date == unique_dates[-2]]
                if not sub_df.empty:
                    yesterday_close = float(sub_df.iloc[-1]["Close"])
                if yesterday_close > 0:
                    stock_gain = ((current_price - yesterday_close) / yesterday_close) * 100
                    if not (1.0 <= stock_gain <= 20.0) and not force_all_directions:
                        return None
    except Exception as ge:
        logger.debug(f"Warning scanner gain calculation safety fallback for {symbol}: {ge}")

    details = get_warning_sign_details(symbol, df)
    warning_triggers = details["triggers"]
    res_level = details["res_level"]
    lows = [float(l) for l in df.tail(15)["Low"].tolist()]

    # Require at least 4 warning signs to confirm a high-conviction Warning Alert
    if len(warning_triggers) >= 4:
        stop_loss = round(res_level * 1.005, 2)
        t1, t2, t3 = find_chart_targets_sell(df, current_price, res_level, min(lows))
        return {
            "symbol": symbol,
            "action": "WARNING_SELL",
            "price": current_price,
            "stoploss": stop_loss,
            "target": t1,
            "target1": t1,
            "target2": t2,
            "target3": t3,
            "risk_reward": f"1:{(current_price - t1) / (stop_loss - current_price):.1f}" if (stop_loss - current_price) > 0 else "1:1.5",
            "priority": "HIGH",
            "reason": f"⚠️ PROFIT BOOKING / REVERSAL WARNING ({len(warning_triggers)} Signs Detected): " + " | ".join(warning_triggers)
        }
    return None

def scan_ticker_strategy(symbol, df, nifty_change=0.0, force_all_directions=False):
    min_gain = 5.0
    max_gain = 15.0
    nifty_threshold = 100.0
    
    if len(df) < 15:
        return None
        
    current_price = float(df.iloc[-1]["Close"])
    
    # 1. Volatility Wick Filter: Skip high-wick volatile stocks ("SL hit machine")
    if check_high_wicks(df):
        logger.info(f"Scanner: {symbol} skipped due to high volatility wicks (SL hit machine)")
        return None
        
    # 2. Time-of-day Filter: Avoid morning open (before 09:30) and end-of-day manipulation (after 15:00/3 PM)
    last_time = df.index[-1]
    if hasattr(last_time, "time") and not force_all_directions:
        t = last_time.time()
        if t < datetime.time(9, 30) or t > datetime.time(15, 0):
            logger.info(f"Scanner: {symbol} skipped due to time-of-day constraint: {t}")
            return None

    # Check if there is a persistent valid signal already active
    cached_sig = validate_cached_signal(symbol, current_price)
    if cached_sig:
        return cached_sig
    
    dates = df.index.date
    unique_dates = sorted(list(set(dates)))
    if len(unique_dates) < 2:
        return None
    yesterday_close = float(df[df.index.date == unique_dates[-2]].iloc[-1]["Close"])
    if yesterday_close <= 0:
        return None
        
    stock_gain = ((current_price - yesterday_close) / yesterday_close) * 100
    first_open = float(df.iloc[0]["Open"])
    weekly_gain = ((current_price - first_open) / first_open) * 100
    
    yesterday_trend, yesterday_gain = get_yesterday_details(df)
    
    # Filter out flat/sideways noise stocks trading between -1.0% and +1.0%
    if -1.0 <= stock_gain <= 1.0 and not force_all_directions:
        return None

    # 5% to 15% gain filter applies to background market scanner unless force_all_directions (Single Scan) is active
    is_5_to_15_increased = (min_gain <= stock_gain <= max_gain) or (min_gain <= yesterday_gain <= max_gain)
    if not is_5_to_15_increased and not force_all_directions:
        return None
        
    is_nifty_bullish = nifty_change >= nifty_threshold
    is_nifty_bearish = nifty_change <= -nifty_threshold
    
    # PDF Rule: Align with market trend. Don't go long on red days, don't short on green days!
    if nifty_change > 0.0 and not force_all_directions:
        is_nifty_bearish = False
    elif nifty_change < 0.0 and not force_all_directions:
        is_nifty_bullish = False
    
    is_hh_hl, is_lh_ll = check_market_structure(df)
    max_range_height = 5.0 if force_all_directions else 3.5
    
    signals = []
    
    # 1. Bullish breakout (BUY) - Higher High / Higher Low Structure & Positive Momentum (> +1.0%)
    if is_nifty_bullish or force_all_directions:
        if stock_gain >= 1.0 or force_all_directions:
            if (weekly_gain <= 20.0 or force_all_directions) and ((yesterday_trend == "BULLISH" and yesterday_gain <= 12.0) or force_all_directions):
                if is_hh_hl or force_all_directions:
                    for range_candles in range(3, 16):
                        for end_idx in range(len(df) - 2, len(df) - 12, -1):
                            if end_idx - range_candles < 0:
                                continue
                            slice_df = df.iloc[end_idx - range_candles:end_idx]
                            range_high = slice_df["High"].max()
                            range_low = slice_df["Low"].min()
                            
                            range_height = ((range_high - range_low) / range_low) * 100
                            if range_height > max_range_height:
                                continue
                                
                            has_breakout = False
                            breakout_idx = -1
                            for b in range(end_idx, len(df) - 1):
                                if df.iloc[b]["Close"] > range_high:
                                    has_breakout = True
                                    breakout_idx = b
                                    break
                            if not has_breakout:
                                continue
                                
                            has_retest = False
                            for r in range(breakout_idx + 1, len(df)):
                                c_low = df.iloc[r]["Low"]
                                if range_high * 0.985 <= c_low <= range_high * 1.015:
                                    has_retest = True
                                    break
                            if not has_retest:
                                continue
                                
                            if range_high * 0.995 <= current_price <= range_high * 1.07:
                                # Anti-Stop-Loss-Hunting based on average lower wicks of the last 15 candles
                                tail_df = df.iloc[max(0, len(df)-15):]
                                lower_wicks = tail_df.apply(lambda r: float(min(r["Open"], r["Close"]) - r["Low"]), axis=1)
                                avg_lower_wick = float(lower_wicks.mean())
                                
                                sl_buffer = max(avg_lower_wick, range_low * 0.003)
                                sl_buffer = min(sl_buffer, range_low * 0.015) # Cap at 1.5% max
                                stop_loss = round(range_low - sl_buffer, 2)
                                
                                risk = current_price - stop_loss
                                if risk <= 0 or (risk / current_price) > 0.055:
                                    continue
                                    
                                # 3 Multi-Tier Intraday Resistance Targets (Small, Mid, Major chart resistances)
                                t1, t2, t3 = find_chart_targets_buy(df, current_price, range_high, range_low)
                                target = t1 # Primary short-term target
                                
                                # Check 1st/2nd Day Breakout limit (avoid profit booking on 3rd day+ extended stocks)
                                if not check_breakout_days_limit(df, "BUY") and not force_all_directions:
                                    logger.info(f"Scanner: {symbol} skipped due to extended breakout days filter (consecutive green days)")
                                    continue
                                    
                                # Daily EMA Filters: Price must be above 50, 100, and 200 EMA
                                emas = get_daily_emas(symbol)
                                if emas:
                                    ema50 = emas["ema50"]
                                    ema100 = emas["ema100"]
                                    ema200 = emas["ema200"]
                                    if current_price < ema50 or current_price < ema100 or current_price < ema200:
                                        continue
                                    reason_txt = f"HH/HL Trend (+{stock_gain:.1f}%). Above Daily EMAs (50: ₹{ema50}, 100: ₹{ema100}, 200: ₹{ema200}). Range High (₹{range_high:.2f}) breakout & retest hold. Anti-Hunt SL (Wicks Avg): ₹{stop_loss:.2f}. Targets: T1: ₹{t1}, T2: ₹{t2}, T3: ₹{t3}"
                                else:
                                    reason_txt = f"HH/HL Trend (+{stock_gain:.1f}%). Range High (₹{range_high:.2f}) breakout & retest hold. Anti-Hunt SL (Wicks Avg): ₹{stop_loss:.2f}. Targets: T1: ₹{t1}, T2: ₹{t2}, T3: ₹{t3}"
                                    
                                signals.append({
                                    "action": "BUY",
                                    "price": current_price,
                                    "stoploss": stop_loss,
                                    "target": t2,
                                    "target1": t1,
                                    "target2": t2,
                                    "target3": t3,
                                    "risk_reward": f"1:{(t2 - current_price) / (current_price - stop_loss):.1f}" if (current_price - stop_loss) > 0 else "1:1.8",
                                    "priority": "HIGH" if (min_gain <= stock_gain <= max_gain) else "NORMAL",
                                    "breakout_idx": breakout_idx,
                                    "range_low": range_low,
                                    "range_high": range_high,
                                    "reason": reason_txt
                                })
                                
    # 2. Bearish breakdown (SELL) - Lower High / Lower Low Structure & Negative/Surge Momentum
    if is_lh_ll or force_all_directions:
        if stock_gain <= -0.5 or yesterday_gain >= 3.0 or is_lh_ll or force_all_directions:
            is_high_priority = (min_gain <= stock_gain <= max_gain) or (yesterday_trend == "BULLISH" and yesterday_gain >= 5.0)
            priority = "HIGH" if is_high_priority else "NORMAL"
            
            for range_candles in range(3, 16):
                for end_idx in range(len(df) - 2, len(df) - 12, -1):
                    if end_idx - range_candles < 0:
                        continue
                    slice_df = df.iloc[end_idx - range_candles:end_idx]
                    range_high = slice_df["High"].max()
                    range_low = slice_df["Low"].min()
                    
                    range_height = ((range_high - range_low) / range_low) * 100
                    if range_height > max_range_height:
                        continue
                        
                    has_breakdown = False
                    breakdown_idx = -1
                    for b in range(end_idx, len(df) - 1):
                        if df.iloc[b]["Close"] < range_low:
                            has_breakdown = True
                            breakdown_idx = b
                            break
                    if not has_breakdown:
                        continue
                        
                    has_retest = False
                    for r in range(breakdown_idx + 1, len(df)):
                        c_high = df.iloc[r]["High"]
                        if range_low * 0.985 <= c_high <= range_low * 1.015:
                            has_retest = True
                            break
                    if not has_retest:
                        continue
                        
                    if range_low * 0.93 <= current_price <= range_low * 1.005:
                        breakdown_candle_high = df.iloc[breakdown_idx]["High"]
                        # Anti-Stop-Loss-Hunting based on average upper wicks of the last 15 candles
                        tail_df = df.iloc[max(0, len(df)-15):]
                        upper_wicks = tail_df.apply(lambda r: float(r["High"] - max(r["Open"], r["Close"])), axis=1)
                        avg_upper_wick = float(upper_wicks.mean())
                        
                        sl_buffer = max(avg_upper_wick, breakdown_candle_high * 0.003)
                        sl_buffer = min(sl_buffer, breakdown_candle_high * 0.015) # Cap at 1.5% max
                        stop_loss = round(breakdown_candle_high + sl_buffer, 2)
                        
                        risk = stop_loss - current_price
                        if risk <= 0 or (risk / current_price) > 0.055:
                            continue
                            
                        # 3 Multi-Tier Intraday Support Targets (Small, Mid, Major chart supports)
                        t1, t2, t3 = find_chart_targets_sell(df, current_price, range_high, range_low)
                        target = t1 # Primary short-term target
                        
                        # Check 1st/2nd Day Breakdown limit (avoid recovery on 3rd day+ extended stocks)
                        if not check_breakout_days_limit(df, "SELL") and not force_all_directions:
                            logger.info(f"Scanner: {symbol} skipped due to extended breakdown days filter (consecutive red days)")
                            continue
                            
                        # Daily EMA Filters: Price must be below 50, 100, and 200 EMA
                        emas = get_daily_emas(symbol)
                        if emas:
                            ema50 = emas["ema50"]
                            ema100 = emas["ema100"]
                            ema200 = emas["ema200"]
                            if current_price > ema50 or current_price > ema100 or current_price > ema200:
                                continue
                            reason_txt = f"LH/LL Trend ({stock_gain:.1f}%). Below Daily EMAs (50: ₹{ema50}, 100: ₹{ema100}, 200: ₹{ema200}). Range Low (₹{range_low:.2f}) breakdown & retest rejection. Anti-Hunt SL (Wicks Avg): ₹{stop_loss:.2f}. Targets: T1: ₹{t1}, T2: ₹{t2}, T3: ₹{t3}"
                        else:
                            reason_txt = f"LH/LL Trend ({stock_gain:.1f}%). Range Low (₹{range_low:.2f}) breakdown & retest rejection. Anti-Hunt SL (Wicks Avg): ₹{stop_loss:.2f}. Targets: T1: ₹{t1}, T2: ₹{t2}, T3: ₹{t3}"
                            
                        signals.append({
                            "action": "SELL",
                            "price": current_price,
                            "stoploss": stop_loss,
                            "target": t2,
                            "target1": t1,
                            "target2": t2,
                            "target3": t3,
                            "risk_reward": f"1:{(current_price - t2) / (stop_loss - current_price):.1f}" if (stop_loss - current_price) > 0 else "1:1.8",
                            "priority": priority,
                            "breakout_idx": breakdown_idx,
                            "range_low": range_low,
                            "range_high": range_high,
                            "reason": reason_txt
                        })
                            
    if not signals:
        return None
        
    # Sort signals by recency (breakout_idx descending) then matching momentum direction
    def signal_sort_key(sig):
        recency = sig.get("breakout_idx", -1)
        is_matching_direction = (sig["action"] == "SELL" and stock_gain < 0) or (sig["action"] == "BUY" and stock_gain >= 0)
        direction_score = 1 if is_matching_direction else 0
        return (recency, direction_score)
        
    signals.sort(key=signal_sort_key, reverse=True)
    best_sig = signals[0]
    
    ret_sig = {
        "symbol": symbol,
        "action": best_sig["action"],
        "price": best_sig["price"],
        "stoploss": best_sig["stoploss"],
        "target": best_sig["target"],
        "target1": best_sig.get("target1", best_sig["target"]),
        "target2": best_sig.get("target2", best_sig["target"]),
        "target3": best_sig.get("target3", best_sig["target"]),
        "risk_reward": best_sig["risk_reward"],
        "priority": best_sig["priority"],
        "range_low": best_sig.get("range_low"),
        "range_high": best_sig.get("range_high"),
        "reason": best_sig["reason"]
    }
    
    # Store in cache to lock parameters and prevent jumping
    active_signals_cache[symbol] = ret_sig
    return ret_sig
                
    return None

notified_scanner_signals = set()

def perform_market_scan():
    global scanned_signals
    try:
        # Prevent infinite memory growth
        if len(notified_scanner_signals) > 500:
            notified_scanner_signals.clear()

        nifty_change = 0.0
        try:
            nifty_df = yf.Ticker("^NSEI").history(period="2d")
            if len(nifty_df) >= 2:
                nifty_change = float(nifty_df.iloc[-1]["Close"] - nifty_df.iloc[-2]["Close"])
        except Exception as ne:
            logger.error(f"Scanner: Failed to fetch Nifty: {ne}")
            return False
            
        tickers = load_scanner_tickers()
        logger.info(f"Scanner: Starting scan of {len(tickers)} symbols...")
        
        new_breakout_signals = []
        new_warning_signals = []
        chunk_size = 150
        
        for i in range(0, len(tickers), chunk_size):
            chunk_tickers = tickers[i:i + chunk_size]
            ns_chunk = [f"{t}.NS" for t in chunk_tickers]
            try:
                data = yf.download(ns_chunk, period="5d", interval="15m", group_by="ticker", progress=False, threads=True)
                for symbol in chunk_tickers:
                    ns_symbol = f"{symbol}.NS"
                    try:
                        ticker_df = None
                        if len(chunk_tickers) == 1:
                            ticker_df = data.dropna(subset=["Close"])
                        elif ns_symbol in data.columns.levels[0]:
                            ticker_df = data[ns_symbol].dropna(subset=["Close"])
                            
                        if ticker_df is not None and len(ticker_df) >= 20:
                            if breakout_scanner_enabled:
                                signal = scan_ticker_strategy(symbol, ticker_df, nifty_change, force_all_directions=False)
                                if signal:
                                    new_breakout_signals.append(signal)
                                    sig_key = f"{signal['symbol']}-{signal['action']}-{signal['price']:.2f}"
                                    if sig_key not in notified_scanner_signals:
                                        notified_scanner_signals.add(sig_key)
                                        priority_txt = "🔥 [HIGH PRIORITY] " if signal.get("priority") == "HIGH" else ""
                                        send_telegram_notification(
                                            f"{priority_txt}[SCANNER] {signal['action']} {signal['symbol']} @ ₹{signal['price']:.2f}\nSL: ₹{signal['stoploss']:.2f}\nReason: {signal['reason']}"
                                        )

                            if warning_scanner_enabled:
                                wsig = scan_warning_sign_strategy(symbol, ticker_df, force_all_directions=False)
                                if wsig:
                                    new_warning_signals.append(wsig)
                                    sig_key = f"{wsig['symbol']}-{wsig['action']}-{wsig['price']:.2f}"
                                    if sig_key not in notified_scanner_signals:
                                        notified_scanner_signals.add(sig_key)
                                        send_telegram_notification(
                                            f"⚠️ [WARNING ALERT] {wsig['symbol']} @ ₹{wsig['price']:.2f}\nSL: ₹{wsig['stoploss']:.2f}\nReason: {wsig['reason']}"
                                        )
                    except Exception:
                        pass
            except Exception as ce:
                logger.error(f"Error downloading chunk {i}: {ce}")
                
        with scanner_lock:
            scanned_breakout_signals = new_breakout_signals
            scanned_warning_signals = new_warning_signals
            scanned_signals = new_breakout_signals + new_warning_signals
            
        logger.info(f"Scanner: Scan complete across {len(tickers)} symbols. Found {len(new_breakout_signals)} breakout & {len(new_warning_signals)} warning signals.")
        return True
    except Exception as e:
        logger.error(f"Error during market scan: {e}")
        return False

breakout_scanner_enabled = True
warning_scanner_enabled = True
scanned_breakout_signals = []
scanned_warning_signals = []

def run_market_scanner():
    logger.info("Market Scanner Thread started.")
    time.sleep(4)
    while True:
        if breakout_scanner_enabled or warning_scanner_enabled:
            perform_market_scan()
        else:
            logger.info("Both Market Scanners are paused. Skipping auto scan.")
        time.sleep(900)

@app.route("/api/signals/scanner-status", methods=["GET"])
def get_scanner_status():
    return jsonify({
        "breakout_enabled": breakout_scanner_enabled,
        "warning_enabled": warning_scanner_enabled,
        "enabled": breakout_scanner_enabled or warning_scanner_enabled
    })

@app.route("/api/signals/scanner-toggle", methods=["POST"])
def toggle_scanner():
    global breakout_scanner_enabled, warning_scanner_enabled
    data = request.json or {}
    scan_type = data.get("type", "breakout").lower()
    enabled = data.get("enabled")
    
    if scan_type == "warning":
        if enabled is not None:
            warning_scanner_enabled = bool(enabled)
        else:
            warning_scanner_enabled = not warning_scanner_enabled
        logger.info(f"Warning Scanner state set to: {warning_scanner_enabled}")
    else:
        if enabled is not None:
            breakout_scanner_enabled = bool(enabled)
        else:
            breakout_scanner_enabled = not breakout_scanner_enabled
        logger.info(f"Breakout Scanner state set to: {breakout_scanner_enabled}")

    return jsonify({
        "success": True,
        "breakout_enabled": breakout_scanner_enabled,
        "warning_enabled": warning_scanner_enabled,
        "enabled": breakout_scanner_enabled or warning_scanner_enabled
    })

# Scanned signals endpoint
@app.route("/api/signals/scanned", methods=["GET"])
def get_scanned_signals():
    with scanner_lock:
        return jsonify({
            "breakout": scanned_breakout_signals,
            "warning": scanned_warning_signals,
            "all": scanned_signals
        })

# Force market scan endpoint
@app.route("/api/signals/scan-now", methods=["POST"])
def force_scan_now():
    success = perform_market_scan()
    with scanner_lock:
        return jsonify({
            "success": success,
            "breakout": scanned_breakout_signals,
            "warning": scanned_warning_signals,
            "signals": scanned_signals
        })

# Scan single stock endpoint
@app.route("/api/signals/scan-single", methods=["POST"])
def scan_single():
    data = request.json
    raw_symbol = data.get("symbol", "").strip()
    if not raw_symbol:
        return jsonify({"success": False, "error": "Symbol is required"}), 400
        
    symbol = raw_symbol.upper()
    ns_symbol = f"{symbol}.NS"
    try:
        nifty_change = 0.0
        try:
            nifty_df = yf.Ticker("^NSEI").history(period="2d")
            if len(nifty_df) >= 2:
                nifty_change = float(nifty_df.iloc[-1]["Close"] - nifty_df.iloc[-2]["Close"])
        except Exception as ne:
            logger.error(f"Single Scan: Failed to fetch Nifty: {ne}")
            
        logger.info(f"Single Scan: Fetching data for {ns_symbol}...")
        df = yf.Ticker(ns_symbol).history(period="5d", interval="15m")
        
        # If direct ticker fetch failed/empty, try auto-resolving company name via yf.Search
        if df.empty or len(df) < 20:
            try:
                logger.info(f"Direct ticker '{ns_symbol}' returned no data. Searching Yahoo Finance for '{raw_symbol}'...")
                search_res = yf.Search(raw_symbol)
                found_symbol = None
                if hasattr(search_res, "quotes") and search_res.quotes:
                    for q in search_res.quotes:
                        sym = q.get("symbol", "")
                        if sym.endswith(".NS"):
                            found_symbol = sym
                            break
                if found_symbol:
                    symbol = found_symbol.replace(".NS", "")
                    ns_symbol = found_symbol
                    logger.info(f"Auto-resolved '{raw_symbol}' -> NSE Symbol: {symbol}")
                    df = yf.Ticker(ns_symbol).history(period="5d", interval="15m")
            except Exception as se:
                logger.error(f"Search resolution error for '{raw_symbol}': {se}")

        if df.empty or len(df) < 15:
            return jsonify({"success": False, "error": f"No market data found for '{raw_symbol}'. Please check the ticker symbol."}), 404
            
        df = df.dropna(subset=["Close"])
        strategy_type = data.get("strategy_type", "BOTH").upper()
        signal = None
        if strategy_type in ["BREAKOUT", "BOTH"]:
            signal = scan_ticker_strategy(symbol, df, nifty_change, force_all_directions=True)
        if not signal and strategy_type in ["WARNING", "BOTH"]:
            signal = scan_warning_sign_strategy(symbol, df, force_all_directions=True)
        
        # Calculate details safely
        current_price = float(df.iloc[-1]["Close"])
        if len(df) >= 20:
            highs = df.iloc[-20:-1]["High"].tolist()
            lows = df.iloc[-20:-1]["Low"].tolist()
        else:
            highs = df.iloc[:-1]["High"].tolist()
            lows = df.iloc[:-1]["Low"].tolist()
            
        range_high = max(highs) if highs else current_price
        range_low = min(lows) if lows else current_price
        range_width_pct = ((range_high - range_low) / range_low) * 100 if range_low > 0 else 0.0
        
        yesterday_df = yf.Ticker(ns_symbol).history(period="3d", interval="1d")
        yesterday_gain = 0.0
        weekly_gain = 0.0
        
        if len(yesterday_df) >= 2:
            y_close = float(yesterday_df.iloc[-2]["Close"])
            y_open = float(yesterday_df.iloc[-2]["Open"])
            yesterday_gain = ((y_close - y_open) / y_open) * 100
            
        if len(yesterday_df) >= 3:
            w_close = float(df.iloc[-1]["Close"])
            w_start = float(yesterday_df.iloc[0]["Open"])
            weekly_gain = ((w_close - w_start) / w_start) * 100
            
        analysis = {
            "symbol": symbol,
            "current_price": current_price,
            "range_high": range_high,
            "range_low": range_low,
            "range_width_pct": range_width_pct,
            "yesterday_gain": yesterday_gain,
            "weekly_gain": weekly_gain,
            "nifty_change": nifty_change,
            "warning_info": get_warning_sign_details(symbol, df)
        }
        
        return jsonify({
            "success": True,
            "signal": signal,
            "analysis": analysis
        })
    except Exception as e:
        logger.error(f"Error scanning single stock {symbol}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500

# Interactive AI Strategy Assistant endpoint
@app.route("/api/ai-chat", methods=["POST"])
def ai_chat():
    data = request.json or {}
    user_query = data.get("question", "").strip()
    if not user_query:
        return jsonify({"success": False, "reply": "Please type a question about your strategy rules or stop loss conditions."})
        
    query_lower = user_query.lower()
    
    # 1. Stop Loss & Anti-SL-Hunting
    if any(k in query_lower for k in ["stop loss", "sl", "anti-hunt", "buffer", "hunting"]):
        reply = """🛡️ <b>Anti-Stop-Loss-Hunting SL Rules (0.5% Buffer):</b><br><br>
• <b>For Bullish (BUY) Trades:</b> SL is placed <b>0.5% below the retest consolidation level</b> (<code>Stop Loss = Range Low × 0.995</code>). This extra 0.5% safety buffer protects your trade from market-maker lower wicks and stop-loss hunts.<br><br>
• <b>For Bearish (SELL) Trades:</b> SL is placed <b>0.5% above the breakdown candle high</b> (<code>Stop Loss = Breakdown High × 1.005</code>). This upper buffer protects your short position from upper wick liquidity sweeps.<br><br>
• <b>Risk Protection:</b> If the calculated risk exceeds 4% of stock price, the trade is rejected to preserve your trading capital."""

    # 2. Target & Risk Reward
    elif any(k in query_lower for k in ["target", "risk reward", "r:r", "rr", "reward", "profit"]):
        reply = """🎯 <b>Target & Risk-to-Reward Ratio (1:2 Minimum):</b><br><br>
• <b>Risk Calculation:</b> <code>Risk = |Entry Price - Anti-Hunt SL|</code><br>
• <b>BUY Target:</b> <code>Target = Entry Price + (2.0 × Risk)</code><br>
• <b>SELL Target:</b> <code>Target = Entry Price - (2.0 × Risk)</code><br><br>
Every trade setup strictly enforces a <b>minimum 1:2 Risk-to-Reward ratio</b>. For every ₹1 of risk, the target aims for at least ₹2 of profit!"""

    # 3. Market Structure (HH/HL and LH/LL)
    elif any(k in query_lower for k in ["structure", "hh", "lh", "trend", "pattern", "higher high", "lower low"]):
        reply = """📈 <b>15-Minute Market Structure Rules:</b><br><br>
• <b>Bullish Trend (BUY):</b> Requires <b>Higher Highs & Higher Lows (HH/HL)</b> on 15m candles. The stock breaks above consolidation resistance and holds the retest bounce.<br><br>
• <b>Bearish Trend (SELL):</b> Requires <b>Lower Highs & Lower Lows (LH/LL)</b> on 15m candles. The stock breaks below consolidation support and experiences a retest rejection."""

    # 4. Noise Filter & 5-15% Gain
    elif any(k in query_lower for k in ["flat", "noise", "1%", "5%", "gain", "momentum", "surge", "chop"]):
        reply = """⚡ <b>Noise Reduction & Momentum Filters:</b><br><br>
• <b>Chop Zone Filter:</b> Stocks trading between <b>-1.0% and +1.0%</b> daily return are completely filtered out to avoid false sideways signals.<br><br>
• <b>Momentum Requirement:</b> Buy trades require positive momentum (stock up ≥ +1.0%). Short trades require downward momentum or strong recent surge (≥ +5.0%) followed by a breakdown."""

    # 5. How trade scanning works
    elif any(k in query_lower for k in ["find", "scan", "how", "work", "stock", "signal", "ticker"]):
        reply = """🔍 <b>How Trade Signals are Found:</b><br><br>
1. <b>Database:</b> Scans all active NSE equities listed on Zerodha (updated dynamically) every 15 minutes.<br>
2. <b>Structure:</b> Analyzes 15m candles for HH/HL (Long) or LH/LL (Short) trend.<br>
3. <b>Consolidation:</b> Finds 8 to 15-candle consolidation range width (≤ 3.5%).<br>
4. <b>Breakout & Retest:</b> Confirms range breakout/breakdown followed by retest hold/rejection.<br>
5. <b>Risk Check:</b> Applies 0.5% Anti-SL-Hunting buffer and calculates 1:2 R:R Target before alerting Telegram!"""

    else:
        reply = f"""🤖 <b>Sandeeps Strategy AI Assistant:</b><br><br>
I analyzed your question: <i>"{user_query}"</i>.<br><br>
Here is how your strategy executes trades:<br>
• <b>Trend Alignment:</b> Checks 15m candle structure (HH/HL for Buy, LH/LL for Sell).<br>
• <b>Consolidation:</b> Finds 8–15 candle range width (≤ 3.5%).<br>
• <b>🛡️ Anti-Hunt SL:</b> Placed 0.5% below retest level (BUY) or 0.5% above breakdown high (SELL).<br>
• <b>🎯 Target:</b> Dynamically calculated for <b>1:2 Risk-to-Reward ratio</b>.<br>
• <b>🚫 Noise Filter:</b> Skips flat stocks between -1% and +1%.<br><br>
Feel free to ask me specifically about Stop Loss, Targets, Market Structure, or single stock setups!"""

    return jsonify({"success": True, "reply": reply})

# Start scanner thread for cloud WSGI deployments (Render / Gunicorn)
try:
    if not any(t.name == "MarketScannerThread" for t in threading.enumerate()):
        scanner_th = threading.Thread(target=run_market_scanner, name="MarketScannerThread", daemon=True)
        scanner_th.start()
        logger.info("Market Scanner Thread started for Cloud Deployment.")
except Exception as _th_err:
    logger.error(f"Scanner thread init error: {_th_err}")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    logger.info(f"Starting Sandeeps Trade Python Backend on port {port}")
    app.run(host="0.0.0.0", port=port, debug=False)
