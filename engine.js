// Real-time Market Data Engine connected to Zerodha Backend
// Fetches historical charts from Yahoo Finance (via backend) and live prices from Zerodha.
// Declared globally for direct use.

const MarketEngine = (() => {
  const BACKEND_URL = 'http://127.0.0.1:5000';
  
  const assets = {
    'RELIANCE': { name: 'Reliance Industries', symbol: 'NSE:RELIANCE', decimals: 2, qtyDecimals: 0 },
    'TCS': { name: 'TCS Ltd', symbol: 'NSE:TCS', decimals: 2, qtyDecimals: 0 },
    'INFY': { name: 'Infosys Ltd', symbol: 'NSE:INFY', decimals: 2, qtyDecimals: 0 },
    'HDFCBANK': { name: 'HDFC Bank Ltd', symbol: 'NSE:HDFCBANK', decimals: 2, qtyDecimals: 0 }
  };

  let activeTimeframe = '5m';
  const timeframeDurations = {
    '1m': 60000,
    '5m': 300000,
    '15m': 900000,
    '60m': 3600000,
    '1d': 86400000
  };
  let candleDurationMs = 300000; // mutable 5m default
  const tickIntervalMs = 2000;     // Poll price every 2 seconds
  
  const marketData = {};
  const tickListeners = [];
  const candleListeners = [];
  
  let intervalId = null;
  let activeAsset = 'RELIANCE';
  let isChecking = false;

  // Calculate Simple Moving Average
  function calculateSMA(candles, period) {
    if (candles.length < period) return null;
    let sum = 0;
    for (let i = candles.length - period; i < candles.length; i++) {
      sum += candles[i].close;
    }
    return parseFloat((sum / period).toFixed(4));
  }

  // Calculate Relative Strength Index (RSI) using Wilders smoothing
  function calculateRSI(candles, period = 14) {
    if (candles.length <= period) return 50;

    let gains = [];
    let losses = [];
    
    for (let i = 1; i < candles.length; i++) {
      const difference = candles[i].close - candles[i - 1].close;
      if (difference >= 0) {
        gains.push(difference);
        losses.push(0);
      } else {
        gains.push(0);
        losses.push(Math.abs(difference));
      }
    }

    let avgGain = gains.slice(0, period).reduce((a, b) => a + b, 0) / period;
    let avgLoss = losses.slice(0, period).reduce((a, b) => a + b, 0) / period;

    for (let i = period; i < gains.length; i++) {
      avgGain = (avgGain * (period - 1) + gains[i]) / period;
      avgLoss = (avgLoss * (period - 1) + losses[i]) / period;
    }

    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    const rsi = 100 - (100 / (1 + rs));
    return parseFloat(rsi.toFixed(2));
  }

  // Attach indicators to the last candle
  function computeIndicators(candles) {
    if (candles.length === 0) return;
    const lastIdx = candles.length - 1;
    candles[lastIdx].sma9 = calculateSMA(candles, 9);
    candles[lastIdx].sma21 = calculateSMA(candles, 21);
    candles[lastIdx].rsi = calculateRSI(candles, 14);
  }

  // Fetch initial history from backend (Yahoo Finance proxy)
  async function fetchHistory(assetKey) {
    try {
      const response = await fetch(`${BACKEND_URL}/api/market/history?symbol=${assetKey}&interval=${activeTimeframe}`);
      if (!response.ok) throw new Error("Failed to load historical candles");
      const candles = await response.json();
      
      // Compute indicators for all downloaded candles
      const processedCandles = [];
      candles.forEach(c => {
        processedCandles.push({
          time: c.time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
          sma9: null,
          sma21: null,
          rsi: 50
        });
        computeIndicators(processedCandles);
      });

      marketData[assetKey] = processedCandles;
      
      // Set current asset price to last close
      if (processedCandles.length > 0) {
        assets[assetKey].price = processedCandles[processedCandles.length - 1].close;
      }
      return true;
    } catch (e) {
      console.error(`Error loading history for ${assetKey}:`, e);
      // Fallback: create a mock history to avoid blank charts
      marketData[assetKey] = generateMockHistory(assetKey);
      return false;
    }
  }

  // Generate local mock fallback data if backend is offline
  function generateMockHistory(assetKey) {
    const data = [];
    let price = assetKey === 'RELIANCE' ? 2450 : assetKey === 'TCS' ? 3850 : assetKey === 'INFY' ? 1420 : 1650;
    let timestamp = Date.now() - (60 * candleDurationMs);
    for (let i = 0; i < 60; i++) {
      price += (Math.random() - 0.49) * (price * 0.001);
      data.push({
        time: timestamp,
        open: price,
        high: price + Math.random()*5,
        low: price - Math.random()*5,
        close: price,
        volume: 5000,
        sma9: null,
        sma21: null,
        rsi: 50
      });
      computeIndicators(data);
      timestamp += candleDurationMs;
    }
    assets[assetKey].price = price;
    return data;
  }

  // Initialize market engine
  async function init() {
    // Load active asset history first
    await fetchHistory(activeAsset);
    // Background fetch other assets in parallel
    for (const key in assets) {
      if (key !== activeAsset) fetchHistory(key);
    }
    startPolling();
  }

  // Pull real-time price from Zerodha LTP api
  async function pollLTP() {
    if (isChecking) return;
    isChecking = true;
    
    try {
      const response = await fetch(`${BACKEND_URL}/api/market/ltp?symbol=${assets[activeAsset].symbol}`);
      if (!response.ok) {
        // Backend is offline or unauthenticated, run mock tick fallback
        isChecking = false;
        simulateFallbackTick(activeAsset);
        return;
      }
      
      const data = await response.json();
      const ltp = data.price;
      
      updateCandles(activeAsset, ltp);
    } catch (e) {
      // API call failed, run mock fallback tick
      simulateFallbackTick(activeAsset);
    } finally {
      isChecking = false;
    }
  }

  function updateCandles(assetKey, lastPrice) {
    assets[assetKey].price = lastPrice;
    
    if (!marketData[assetKey]) marketData[assetKey] = [];
    const candles = marketData[assetKey];
    
    if (candles.length === 0) {
      candles.push({
        time: Math.floor(Date.now() / candleDurationMs) * candleDurationMs,
        open: lastPrice,
        high: lastPrice,
        low: lastPrice,
        close: lastPrice,
        volume: 0
      });
    }

    const lastCandle = candles[candles.length - 1];
    const now = Date.now();
    
    // Check if we entered a new 5-minute candle block
    const currentCandleBucket = Math.floor(now / candleDurationMs) * candleDurationMs;
    const isNewCandle = currentCandleBucket > lastCandle.time;

    if (isNewCandle) {
      // Finalize indicator values for closed candle
      computeIndicators(candles);
      
      // Notify closed candle
      candleListeners.forEach(cb => cb(assetKey, lastCandle, candles));

      // Append new active candle
      const newCandle = {
        time: currentCandleBucket,
        open: lastCandle.close,
        high: Math.max(lastCandle.close, lastPrice),
        low: Math.min(lastCandle.close, lastPrice),
        close: lastPrice,
        volume: 100,
        sma9: null,
        sma21: null,
        rsi: 50
      };
      candles.push(newCandle);

      // Truncate list size
      if (candles.length > 250) candles.shift();
    } else {
      // Update active candle
      lastCandle.close = lastPrice;
      lastCandle.high = Math.max(lastCandle.high, lastPrice);
      lastCandle.low = Math.min(lastCandle.low, lastPrice);
      lastCandle.volume += 10;
    }

    // Refresh indicators on the updated active candle
    computeIndicators(candles);

    // Notify price update listeners
    tickListeners.forEach(cb => cb(assetKey, lastPrice, lastCandle, candles));
  }

  // Backup mock simulator if Kite API is not authenticated/configured yet
  function simulateFallbackTick(assetKey) {
    const candles = marketData[assetKey];
    if (!candles || candles.length === 0) return;
    
    const lastPrice = assets[assetKey].price;
    const changePercent = (Math.random() - 0.5) * 0.001; // Tiny mock fluctuation
    const newPrice = parseFloat((lastPrice * (1 + changePercent)).toFixed(2));
    
    updateCandles(assetKey, newPrice);
  }

  function startPolling() {
    if (intervalId) clearInterval(intervalId);
    intervalId = setInterval(pollLTP, tickIntervalMs);
  }

  async function selectAsset(assetKey) {
    if (assets[assetKey]) {
      activeAsset = assetKey;
      
      // If history is not populated, fetch it
      if (!marketData[assetKey] || marketData[assetKey].length < 20) {
        await fetchHistory(assetKey);
      }
      
      const candles = marketData[assetKey];
      const lastCandle = candles[candles.length - 1];
      
      // Trigger update immediately
      tickListeners.forEach(cb => cb(assetKey, assets[assetKey].price, lastCandle, candles));
    }
  }

  async function addAsset(symbol) {
    const key = symbol.toUpperCase().trim();
    if (assets[key]) return true;
    
    assets[key] = {
      name: key,
      symbol: `NSE:${key}`,
      decimals: 2,
      qtyDecimals: 0,
      price: 0.00
    };
    
    const success = await fetchHistory(key);
    return success;
  }

  async function setTimeframe(timeframe) {
    if (timeframeDurations[timeframe]) {
      activeTimeframe = timeframe;
      candleDurationMs = timeframeDurations[timeframe];
      
      await fetchHistory(activeAsset);
      
      const candles = marketData[activeAsset];
      const lastCandle = candles[candles.length - 1];
      tickListeners.forEach(cb => cb(activeAsset, assets[activeAsset].price, lastCandle, candles));
    }
  }

  return {
    init,
    getAssets: () => assets,
    getAssetData: (key) => marketData[key] || [],
    getActiveAsset: () => activeAsset,
    onTick: (cb) => tickListeners.push(cb),
    onCandleClosed: (cb) => candleListeners.push(cb),
    selectAsset,
    refreshHistory: (key) => fetchHistory(key),
    addAsset,
    getTimeframe: () => activeTimeframe,
    getCandleDuration: () => candleDurationMs,
    setTimeframe
  };
})();
