// Trading Rules / Condition Engine
// Manages user-defined rules and evaluates them against live price and technical indicators.
// Declared globally for direct use.

const RulesController = (() => {
  let rules = [];
  let ruleCounter = 0;
  const triggerListeners = [];

  function onRuleTrigger(cb) {
    triggerListeners.push(cb);
  }

  function addRule(ruleData) {
    ruleCounter++;
    const rule = {
      id: `RULE-${ruleCounter}`,
      asset: ruleData.asset,
      indicator1: ruleData.indicator1,       // 'PRICE', 'SMA9', 'SMA21', 'RSI'
      operator: ruleData.operator,           // '>', '<', 'CROSSES_ABOVE', 'CROSSES_BELOW'
      indicator2: ruleData.indicator2,       // 'VALUE', 'PRICE', 'SMA9', 'SMA21', 'RSI'
      value: parseFloat(ruleData.value) || 0, // static value if indicator2 is 'VALUE'
      action: ruleData.action,               // 'BUY', 'SELL'
      qty: parseFloat(ruleData.qty) || 0.1,
      isOneShot: ruleData.isOneShot !== false, // true or false
      lastTriggerCandleTime: 0               // To prevent multiple triggers on same candle
    };
    rules.push(rule);
    return rule;
  }

  function removeRule(id) {
    rules = rules.filter(r => r.id !== id);
  }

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

  // Get value of indicator on a specific candle
  function getIndicatorValue(candle, indicatorName, staticValue) {
    if (!candle) return null;
    switch (indicatorName) {
      case 'PRICE': return candle.close;
      case 'SMA9': return candle.sma9;
      case 'SMA21': return candle.sma21;
      case 'RSI': return candle.rsi;
      case 'VALUE': return staticValue;
      default: return null;
    }
  }

  // Evaluates all rules for the active asset tick
  function evaluateRules(assetKey, nextPrice, lastCandle, candles) {
    if (candles.length < 2) return;
    const prevCandle = candles[candles.length - 2];
    
    // We want to scan and evaluate rules matching this asset
    const matchingRules = rules.filter(r => r.asset === assetKey);
    
    matchingRules.forEach(rule => {
      // Prevent double triggers on the exact same candle time
      if (rule.lastTriggerCandleTime === lastCandle.time) return;

      const yesterdayClose = getYesterdayClose(candles);

      const val1_current = rule.indicator1 === 'DAILY_CHANGE_PCT'
        ? (yesterdayClose > 0 ? ((nextPrice - yesterdayClose) / yesterdayClose) * 100 : 0)
        : getIndicatorValue(lastCandle, rule.indicator1);

      const val2_current = getIndicatorValue(lastCandle, rule.indicator2, rule.value);
      
      const val1_prev = rule.indicator1 === 'DAILY_CHANGE_PCT'
        ? (yesterdayClose > 0 ? ((prevCandle.close - yesterdayClose) / yesterdayClose) * 100 : 0)
        : getIndicatorValue(prevCandle, rule.indicator1);

      const val2_prev = getIndicatorValue(prevCandle, rule.indicator2, rule.value);

      if (val1_current === null || val2_current === null) return;

      let isTriggered = false;

      switch (rule.operator) {
        case '>':
          if (val1_current > val2_current) {
            isTriggered = true;
          }
          break;
        case '<':
          if (val1_current < val2_current) {
            isTriggered = true;
          }
          break;
        case 'CROSSES_ABOVE':
          if (val1_prev !== null && val2_prev !== null) {
            if (val1_prev <= val2_prev && val1_current > val2_current) {
              isTriggered = true;
            }
          }
          break;
        case 'CROSSES_BELOW':
          if (val1_prev !== null && val2_prev !== null) {
            if (val1_prev >= val2_prev && val1_current < val2_current) {
              isTriggered = true;
            }
          }
          break;
      }

      if (isTriggered) {
        rule.lastTriggerCandleTime = lastCandle.time;
        
        // Trigger listeners
        triggerListeners.forEach(cb => cb(rule, nextPrice));

        if (rule.isOneShot) {
          removeRule(rule.id);
        }
      }
    });
  }

  // Text formatter for rule readability in UI
  function formatRuleExpression(rule) {
    const operand1 = rule.indicator1 === 'DAILY_CHANGE_PCT' ? 'Daily Change %' : rule.indicator1;
    const operand2 = rule.indicator2 === 'VALUE' 
      ? (rule.indicator1 === 'DAILY_CHANGE_PCT' ? `${rule.value}%` : rule.value)
      : rule.indicator2;
    let opText = '';
    switch(rule.operator) {
      case '>': opText = '>'; break;
      case '<': opText = '<'; break;
      case 'CROSSES_ABOVE': opText = 'crosses above'; break;
      case 'CROSSES_BELOW': opText = 'crosses below'; break;
    }
    return `${operand1} ${opText} ${operand2}`;
  }

  return {
    addRule,
    removeRule,
    getRules: () => rules,
    evaluateRules,
    onRuleTrigger,
    formatRuleExpression
  };
})();
