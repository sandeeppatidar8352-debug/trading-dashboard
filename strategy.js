// AegisTrade - Advanced Strategy Module
// Implements Nifty-filtered consolidation breakout and retest logic.
// Declared globally for direct use.

const AdvancedStrategy = (() => {

  // Helper to extract previous close price from history to calculate daily % change
  function getYesterdayClose(candles) {
    if (!candles || candles.length === 0) return 0;
    const lastCandle = candles[candles.length - 1];
    const lastDate = new Date(lastCandle.time).toDateString();
    
    for (let i = candles.length - 2; i >= 0; i--) {
      const candleDate = new Date(candles[i].time).toDateString();
      if (candleDate !== lastDate) {
        return candles[i].close;
      }
    }
    return candles[0].open;
  }

  // Helper to calculate yesterday's daily candle direction (bullish or bearish) and its gain %
  function getYesterdayDetails(candles) {
    if (!candles || candles.length === 0) return { trend: 'NEUTRAL', gainPercent: 0 };
    
    const lastCandle = candles[candles.length - 1];
    const lastDateString = new Date(lastCandle.time).toDateString();
    
    // Gather all candles that belong to yesterday
    let yesterdayDateString = null;
    const yesterdayCandles = [];
    
    for (let i = candles.length - 2; i >= 0; i--) {
      const dateStr = new Date(candles[i].time).toDateString();
      if (dateStr !== lastDateString) {
        if (yesterdayDateString === null) {
          yesterdayDateString = dateStr;
        }
        if (dateStr === yesterdayDateString) {
          yesterdayCandles.unshift(candles[i]);
        } else {
          break; // We reached the day before yesterday
        }
      }
    }
    
    if (yesterdayCandles.length === 0) return { trend: 'NEUTRAL', gainPercent: 0 };
    
    const open = yesterdayCandles[0].open;
    const close = yesterdayCandles[yesterdayCandles.length - 1].close;
    const gainPercent = ((close - open) / open) * 100;
    
    let trend = 'NEUTRAL';
    if (close > open) trend = 'BULLISH';
    else if (close < open) trend = 'BEARISH';
    
    return { trend, gainPercent };
  }

  // Core scanner to evaluate Nifty Breakout/Retest Strategy
  function scanBreakoutRetest({
    assetKey,
    currentPrice,
    candles,
    niftyPoints,
    niftyThreshold,
    rangeCandles,
    minGain,
    maxGain
  }) {
    if (!candles || candles.length < rangeCandles + 5) return null;

    // Check Nifty Trend Alignment
    const isNiftyBullish = niftyPoints >= niftyThreshold;
    const isNiftyBearish = niftyPoints <= -niftyThreshold;

    if (!isNiftyBullish && !isNiftyBearish) {
      return null; // Trend is neutral, stay out of the market
    }

    // Get stock daily change %
    const yesterdayClose = getYesterdayClose(candles);
    if (yesterdayClose <= 0) return null;
    const stockGainPercent = ((currentPrice - yesterdayClose) / yesterdayClose) * 100;

    // Calculate weekly gain percent (relative to the first candle in our 5-day dataset)
    const firstCandle = candles[0];
    const weeklyGainPercent = ((currentPrice - firstCandle.open) / firstCandle.open) * 100;

    // Get yesterday's aggregate candle details
    const yesterday = getYesterdayDetails(candles);

    // Mandatory Filter: Stock MUST have a 5% to 15% increase (either Today's Gain OR Yesterday's Gain)!
    const is5To15Increased = (stockGainPercent >= minGain && stockGainPercent <= maxGain) || (yesterday.gainPercent >= minGain && yesterday.gainPercent <= maxGain);
    if (!is5To15Increased) {
      return null;
    }

    // 1. BULLISH BREAKOUT SCAN
    if (isNiftyBullish) {
      // Stock daily gain must be between minGain and maxGain for Buy setups
      if (stockGainPercent < minGain || stockGainPercent > maxGain) {
        return null;
      }
      // Rule B: Long only stocks that have NOT increased more than 20% in a week
      if (weeklyGainPercent > 20) {
        return null;
      }

      // Rule C: Yesterday's daily candle must be BULLISH (Green) but not more than 12% gain
      if (yesterday.trend !== 'BULLISH' || yesterday.gainPercent > 12) {
        return null;
      }

      // Sweep historical candles to find consolidation range followed by a breakout
      for (let endIdx = candles.length - 3; endIdx >= candles.length - 12; endIdx--) {
        if (endIdx - rangeCandles < 0) continue;

        const slice = candles.slice(endIdx - rangeCandles, endIdx);
        const rangeHigh = Math.max(...slice.map(c => c.high));
        const rangeLow = Math.min(...slice.map(c => c.low));
        
        const rangeHeightPercent = ((rangeHigh - rangeLow) / rangeLow) * 100;
        if (rangeHeightPercent > 1.8) continue;

        // Verify breakout
        let hasBreakout = false;
        let breakoutCandle = null;
        let breakoutIdx = -1;
        for (let b = endIdx; b < candles.length - 1; b++) {
          if (candles[b].close > rangeHigh) {
            hasBreakout = true;
            breakoutCandle = candles[b];
            breakoutIdx = b;
            break;
          }
        }
        if (!hasBreakout) continue;

        // Verify pullback/retest
        let hasRetest = false;
        for (let r = breakoutIdx + 1; r < candles.length; r++) {
          const c = candles[r];
          if (c.low <= rangeHigh * 1.0025 && c.low >= rangeHigh * 0.9975) {
            hasRetest = true;
            break;
          }
        }
        if (!hasRetest) continue;

        // Trigger Entry
        if (currentPrice > rangeHigh && currentPrice <= rangeHigh * 1.03) {
          const stopLoss = parseFloat((rangeLow * 0.998).toFixed(2));
          return {
            action: 'BUY',
            price: currentPrice,
            stoploss: stopLoss,
            priority: 'HIGH',
            reason: `Stock up ${stockGainPercent.toFixed(1)}% today. Consolidation Range High (₹${rangeHigh.toFixed(2)}) breakout & retest. SL below range low (₹${stopLoss.toFixed(2)})`
          };
        }
      }
    }

    // 2. BEARISH BREAKDOWN SCAN
    if (isNiftyBearish) {
      const isHighPriority = (stockGainPercent >= minGain && stockGainPercent <= maxGain) || (yesterday.trend === 'BULLISH' && yesterday.gainPercent >= 5);
      const priority = isHighPriority ? 'HIGH' : 'NORMAL';

      // Sweep historical candles to find consolidation range followed by a breakdown
      for (let endIdx = candles.length - 3; endIdx >= candles.length - 12; endIdx--) {
        if (endIdx - rangeCandles < 0) continue;

        const slice = candles.slice(endIdx - rangeCandles, endIdx);
        const rangeHigh = Math.max(...slice.map(c => c.high));
        const rangeLow = Math.min(...slice.map(c => c.low));
        
        const rangeHeightPercent = ((rangeHigh - rangeLow) / rangeLow) * 100;
        if (rangeHeightPercent > 1.8) continue;

        // Verify breakdown
        let hasBreakdown = false;
        let breakdownCandle = null;
        let breakdownIdx = -1;
        for (let b = endIdx; b < candles.length - 1; b++) {
          if (candles[b].close < rangeLow) {
            hasBreakdown = true;
            breakdownCandle = candles[b];
            breakdownIdx = b;
            break;
          }
        }
        if (!hasBreakdown) continue;

        // Verify retest
        let hasRetest = false;
        for (let r = breakdownIdx + 1; r < candles.length; r++) {
          const c = candles[r];
          if (c.high >= rangeLow * 0.9975 && c.high <= rangeLow * 1.0025) {
            hasRetest = true;
            break;
          }
        }
        if (!hasRetest) continue;

        // Trigger Short Sell
        if (currentPrice < rangeLow && currentPrice >= rangeLow * 0.97) {
          const stopLoss = parseFloat((breakdownCandle.high * 1.002).toFixed(2));
          return {
            action: 'SELL',
            price: currentPrice,
            stoploss: stopLoss,
            priority: priority,
            reason: `Nifty Bearish (${niftyPoints.toFixed(0)} pts). Consolidation Range Low (₹${rangeLow.toFixed(2)}) breakdown & retest. SL above breakdown high (₹${stopLoss.toFixed(2)})`
          };
        }
      }
    }

    return null;
  }

  return {
    scanBreakoutRetest
  };
})();
