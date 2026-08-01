// Portfolio Controller linked to Zerodha Kite Connect API
// Communicates with Python backend to load actual funds, holdings, and execute orders.
// Declared globally for direct use.

const PortfolioController = (() => {
  const BACKEND_URL = 'http://127.0.0.1:5000';
  
  let cash = 0.00;
  let netWorth = 0.00;
  const holdings = {}; // { 'RELIANCE': { quantity, averageBuyPrice, lastPrice } }
  const activePositions = []; // Net active intraday/delivery positions
  const tradeHistory = []; // Local trade ledger
  const updateListeners = [];
  let tradeCounter = 0;

  function onUpdate(cb) {
    updateListeners.push(cb);
  }

  function triggerUpdate() {
    updateListeners.forEach(cb => cb());
  }

  // Poll Zerodha actual portfolio status (cash, holdings, positions)
  async function refreshPortfolio() {
    try {
      const response = await fetch(`${BACKEND_URL}/api/portfolio`);
      if (!response.ok) return false;

      const data = await response.json();
      cash = parseFloat(data.cash);
      
      // Clear and rebuild holdings
      for (const key in holdings) delete holdings[key];
      Object.assign(holdings, data.holdings);
      
      activePositions.length = 0;
      data.positions.forEach(p => activePositions.push(p));
      
      triggerUpdate();
      return true;
    } catch (e) {
      console.warn("Failed to fetch Zerodha portfolio data", e);
      return false;
    }
  }

  function getNetWorth(currentPrices) {
    let assetsValue = 0;
    
    // Sum standard holdings value
    for (const symbol in holdings) {
      const qty = holdings[symbol].quantity;
      const price = currentPrices[symbol] || holdings[symbol].lastPrice || 0;
      assetsValue += qty * price;
    }
    
    // Sum active open position values
    activePositions.forEach(pos => {
      assetsValue += pos.pnl; // Incorporate running unrealized gains/losses
    });
    
    netWorth = parseFloat((cash + assetsValue).toFixed(2));
    return netWorth;
  }

  // Place order via backend proxy
  async function executeBuy(symbol, price, qty, isAuto = false, stoploss = null) {
    try {
      const payload = {
        symbol: symbol,
        action: 'BUY',
        qty: qty,
        product: 'CNC'
      };
      if (stoploss !== null) payload.stoploss = stoploss;

      const response = await fetch(`${BACKEND_URL}/api/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      if (!data.success) {
        SoundController.playCancel();
        return { success: false, reason: data.error || 'API execution error' };
      }

      // Log trade locally
      tradeCounter++;
      const trade = {
        id: data.order_id || `ORD-${tradeCounter.toString().padStart(5, '0')}`,
        timestamp: Date.now(),
        asset: symbol,
        type: 'BUY',
        qty,
        price,
        pl: 0,
        auto: isAuto
      };
      
      tradeHistory.unshift(trade);
      SoundController.playTrade();
      
      // Fetch updated portfolio balances from Zerodha in 1.5 seconds (gives exchange time to process)
      setTimeout(refreshPortfolio, 1500);
      
      return { success: true, trade };
    } catch (e) {
      SoundController.playCancel();
      return { success: false, reason: 'Network failure calling Zerodha backend' };
    }
  }

  async function executeSell(symbol, price, qty, isAuto = false, stoploss = null) {
    try {
      const payload = {
        symbol: symbol,
        action: 'SELL',
        qty: qty,
        product: 'CNC'
      };
      if (stoploss !== null) payload.stoploss = stoploss;

      const response = await fetch(`${BACKEND_URL}/api/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      if (!data.success) {
        SoundController.playCancel();
        return { success: false, reason: data.error || 'API execution error' };
      }

      tradeCounter++;
      
      // Calculate estimated realized P/L if holding exists in our records
      let estPL = 0;
      if (holdings[symbol]) {
        estPL = (price - holdings[symbol].averageBuyPrice) * qty;
      }

      const trade = {
        id: data.order_id || `ORD-${tradeCounter.toString().padStart(5, '0')}`,
        timestamp: Date.now(),
        asset: symbol,
        type: 'SELL',
        qty,
        price,
        pl: estPL,
        auto: isAuto
      };
      
      tradeHistory.unshift(trade);
      SoundController.playTrade();
      
      setTimeout(refreshPortfolio, 1500);
      
      return { success: true, trade };
    } catch (e) {
      SoundController.playCancel();
      return { success: false, reason: 'Network failure calling Zerodha backend' };
    }
  }

  function getStats() {
    const totalTrades = tradeHistory.length;
    const sellTrades = tradeHistory.filter(t => t.type === 'SELL');
    const winningTrades = sellTrades.filter(t => t.pl > 0).length;
    const winRate = sellTrades.length > 0 ? parseFloat(((winningTrades / sellTrades.length) * 100).toFixed(1)) : 0;
    const totalClosedPL = sellTrades.reduce((acc, curr) => acc + curr.pl, 0);

    return {
      totalTrades,
      winRate,
      totalClosedPL: parseFloat(totalClosedPL.toFixed(2))
    };
  }

  return {
    getCash: () => cash,
    getHoldings: () => holdings,
    getTradeHistory: () => tradeHistory,
    getNetWorth,
    executeBuy,
    executeSell,
    getStats,
    onUpdate,
    refreshPortfolio
  };
})();
