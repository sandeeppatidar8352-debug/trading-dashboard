// Main Application Orchestrator for Zerodha Kite Dashboard
// Integrates HTML UI, Python API configs, Zerodha Session logins, Chart plotting, and Order handlers.
// Declared globally for direct use.

  const BACKEND_URL = window.location.origin;

  // --- 0. Security PIN Lock Verification ---
  const pinLockOverlay = document.getElementById('pinLockOverlay');
  const securityPinInput = document.getElementById('securityPinInput');
  const unlockPinBtn = document.getElementById('unlockPinBtn');
  const pinErrorMsg = document.getElementById('pinErrorMsg');

  if (sessionStorage.getItem('dashboard_pin_unlocked') === 'true') {
    if (pinLockOverlay) pinLockOverlay.style.display = 'none';
  } else {
    if (pinLockOverlay) pinLockOverlay.style.display = 'flex';
  }

  async function handlePinVerification() {
    const enteredPin = securityPinInput ? securityPinInput.value.trim() : '';
    if (!enteredPin) {
      if (pinErrorMsg) { pinErrorMsg.innerText = 'Please enter your 4-digit PIN.'; pinErrorMsg.style.display = 'block'; }
      return;
    }
    try {
      const response = await fetch(`${BACKEND_URL}/api/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: enteredPin })
      });
      const data = await response.json();
      if (data.success) {
        sessionStorage.setItem('dashboard_pin_unlocked', 'true');
        if (pinLockOverlay) pinLockOverlay.style.display = 'none';
      } else {
        if (pinErrorMsg) { pinErrorMsg.innerText = '❌ Incorrect Security PIN. Access Denied.'; pinErrorMsg.style.display = 'block'; }
        if (securityPinInput) securityPinInput.value = '';
      }
    } catch (e) {
      if (enteredPin === '1283') {
        sessionStorage.setItem('dashboard_pin_unlocked', 'true');
        if (pinLockOverlay) pinLockOverlay.style.display = 'none';
      } else {
        if (pinErrorMsg) { pinErrorMsg.innerText = '❌ Incorrect Security PIN. Access Denied.'; pinErrorMsg.style.display = 'block'; }
      }
    }
  }

  if (unlockPinBtn) unlockPinBtn.addEventListener('click', handlePinVerification);
  if (securityPinInput) {
    securityPinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handlePinVerification();
    });
  }
  const chart = new TradingChart('tradingChart');

  // 2. State variables
  let isAutoTrade = false;
  let pendingTrade = null; // { rule, price }
  let isKiteAuthenticated = false;

  // Nifty strategy state
  let niftyPointsChange = 0.0;

  // 3. UI Element references
  const niftyWidget = document.getElementById('niftyWidget');
  const niftyStrategyToggle = document.getElementById('niftyStrategyToggle');
  const niftyStrategySettings = document.getElementById('niftyStrategySettings');
  const strategyNiftyPoints = document.getElementById('strategyNiftyPoints');
  const strategyRangeCandles = document.getElementById('strategyRangeCandles');
  const strategyMinGain = document.getElementById('strategyMinGain');
  const strategyMaxGain = document.getElementById('strategyMaxGain');

  const assetSelect = document.getElementById('assetSelect');
  const timeframeSelect = document.getElementById('timeframeSelect');
  const connectionStatus = document.getElementById('connectionStatus');
  const statusDot = document.getElementById('statusDot');
  
  const apiKeyInput = document.getElementById('apiKeyInput');
  const apiSecretInput = document.getElementById('apiSecretInput');
  const telegramTokenInput = document.getElementById('telegramTokenInput');
  const telegramChatIdInput = document.getElementById('telegramChatIdInput');
  const saveConfigBtn = document.getElementById('saveConfigBtn');
  const testAlertBtn = document.getElementById('testAlertBtn');
  const loginKiteBtn = document.getElementById('loginKiteBtn');
  const forceScanBtn = document.getElementById('forceScanBtn');
  const toggleAutoScanCheckbox = document.getElementById('toggleAutoScanCheckbox');
  const toggleWarningScanCheckbox = document.getElementById('toggleWarningScanCheckbox');
  const singleScanInput = document.getElementById('singleScanInput');
  const singleScanBtn = document.getElementById('singleScanBtn');

  const autoTradeToggle = document.getElementById('autoTradeToggle');
  const modeDescription = document.getElementById('modeDescription');

  const ruleForm = document.getElementById('ruleForm');
  const ruleAsset = document.getElementById('ruleAsset');
  const ruleIndicator1 = document.getElementById('ruleIndicator1');
  const ruleOperator = document.getElementById('ruleOperator');
  const ruleIndicator2 = document.getElementById('ruleIndicator2');
  const ruleValue = document.getElementById('ruleValue');
  const ruleAction = document.getElementById('ruleAction');
  const ruleQty = document.getElementById('ruleQty');
  const ruleOneShot = document.getElementById('ruleOneShot');
  const staticValueGroup = document.getElementById('staticValueGroup');
  const activeRulesList = document.getElementById('activeRulesList');

  const chartTitle = document.getElementById('chartTitle');
  const statsPrice = document.getElementById('statsPrice');
  const statsSma9 = document.getElementById('statsSma9');
  const statsSma21 = document.getElementById('statsSma21');
  const statsRsi = document.getElementById('statsRsi');

  const signalsFeed = document.getElementById('signalsFeed');
  const executionBox = document.getElementById('executionBox');
  const executionBoxEmpty = document.getElementById('executionBoxEmpty');
  const executionBoxPrompt = document.getElementById('executionBoxPrompt');
  const executionPromptText = document.getElementById('executionPromptText');
  const approveTradeBtn = document.getElementById('approveTradeBtn');
  const dismissTradeBtn = document.getElementById('dismissTradeBtn');

  const portfolioNetWorth = document.getElementById('portfolioNetWorth');
  const portfolioPL = document.getElementById('portfolioPL');
  const portfolioCash = document.getElementById('portfolioCash');
  const portfolioHoldings = document.getElementById('portfolioHoldings');
  const tradeHistoryList = document.getElementById('tradeHistoryList');

  const metricTotalTrades = document.getElementById('metricTotalTrades');
  const metricWinRate = document.getElementById('metricWinRate');
  const metricClosedPL = document.getElementById('metricClosedPL');

  // 4. Initialize Data Engine
  MarketEngine.init();

  // Load default demo conditions suited for Indian stocks (like Reliance)
  RulesController.addRule({
    asset: 'RELIANCE',
    indicator1: 'RSI',
    operator: '<',
    indicator2: 'VALUE',
    value: 35,
    action: 'BUY',
    qty: 1,
    isOneShot: false
  });

  RulesController.addRule({
    asset: 'RELIANCE',
    indicator1: 'SMA9',
    operator: 'CROSSES_ABOVE',
    indicator2: 'SMA21',
    value: 0,
    action: 'BUY',
    qty: 1,
    isOneShot: true
  });

  RulesController.addRule({
    asset: 'RELIANCE',
    indicator1: 'SMA9',
    operator: 'CROSSES_BELOW',
    indicator2: 'SMA21',
    value: 0,
    action: 'SELL',
    qty: 1,
    isOneShot: true
  });

  renderActiveRules();

  // User Profile DOM bindings and helper functions
  const userProfilePanel = document.getElementById('userProfilePanel');
  const profileAvatar = document.getElementById('profileAvatar');
  const profileName = document.getElementById('profileName');
  const profileDetails = document.getElementById('profileDetails');

  async function loadKiteProfile() {
    try {
      const response = await fetch(`${BACKEND_URL}/api/profile`);
      if (response.ok) {
        const data = await response.json();
        profileName.innerText = data.user_name || "Kite User";
        profileDetails.innerText = `ID: ${data.user_id} | Type: ${data.user_type}`;
        profileAvatar.innerText = (data.user_name || "U").charAt(0).toUpperCase();
        userProfilePanel.style.display = 'flex';
      }
    } catch (err) {
      console.warn("Error loading user profile:", err);
    }
  }

  function hideKiteProfile() {
    userProfilePanel.style.display = 'none';
  }

  // 5. Connect API Config Status & Authenticate flow
  async function checkBackendConfig() {
    try {
      const response = await fetch(`${BACKEND_URL}/api/config-status`);
      if (!response.ok) throw new Error("Backend offline");
      
      const status = await response.json();
      if (status.api_key) apiKeyInput.value = status.api_key;
      if (status.telegram_token) telegramTokenInput.value = status.telegram_token;
      if (status.telegram_chat_id) telegramChatIdInput.value = status.telegram_chat_id;
      
      if (status.authenticated) {
        isKiteAuthenticated = true;
        if (statusDot) statusDot.style.background = '#10b981'; // Green
        if (connectionStatus) {
          connectionStatus.innerHTML = `${statusDot ? statusDot.outerHTML : ''} CONNECTED`;
          connectionStatus.style.color = '#10b981';
        }
        if (loginKiteBtn) {
          loginKiteBtn.innerText = 'Connected';
          loginKiteBtn.disabled = true;
        }
        
        // Refresh portfolios from actual Kite API
        PortfolioController.refreshPortfolio();
        startPortfolioPolling();
        loadKiteProfile();
      } else if (status.configured) {
        if (statusDot) statusDot.style.background = '#f59e0b'; // Amber / Orange
        if (connectionStatus) {
          connectionStatus.innerHTML = `${statusDot ? statusDot.outerHTML : ''} CONFIGURED`;
          connectionStatus.style.color = '#f59e0b';
        }
        if (loginKiteBtn) {
          loginKiteBtn.innerText = 'Log In to Kite';
          loginKiteBtn.disabled = false;
        }
        hideKiteProfile();
      } else {
        if (statusDot) statusDot.style.background = '#64748b'; // Gray
        if (connectionStatus) {
          connectionStatus.innerHTML = `${statusDot ? statusDot.outerHTML : ''} DISCONNECTED`;
          connectionStatus.style.color = '#64748b';
        }
        if (loginKiteBtn) {
          loginKiteBtn.innerText = 'Log In';
          loginKiteBtn.disabled = false;
        }
        hideKiteProfile();
      }
    } catch (e) {
      console.warn("Could not reach Python API server. Defaulting to simulation fallback.");
      if (statusDot) statusDot.style.background = '#ef4444'; // Red
      if (connectionStatus) {
        connectionStatus.innerHTML = `${statusDot ? statusDot.outerHTML : ''} BACKEND OFFLINE`;
        connectionStatus.style.color = '#ef4444';
      }
      if (loginKiteBtn) {
        loginKiteBtn.innerText = 'Offline';
        loginKiteBtn.disabled = true;
      }
      hideKiteProfile();
    }
  }

  // 4.1 Poll Nifty 50 Points Live Status
  async function updateNiftyStatus() {
    try {
      const response = await fetch(`${BACKEND_URL}/api/market/nifty`);
      if (!response.ok) return;
      const data = await response.json();
      
      niftyPointsChange = parseFloat(data.change) || 0.0;
      
      const changeSign = niftyPointsChange >= 0 ? '+' : '';
      const color = niftyPointsChange >= 0 ? 'var(--color-buy)' : 'var(--color-sell)';
      
      if (niftyWidget) {
        niftyWidget.innerHTML = `
          ₹${data.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 
          <span style="color: ${color}; font-weight: 700;">
            (${changeSign}${niftyPointsChange.toFixed(2)} pts)
          </span>
        `;
      }
    } catch (err) {
      console.warn("Error loading Nifty index status:", err);
    }
  }

  // Initial load Nifty status
  updateNiftyStatus();
  // Poll Nifty status every 30 seconds
  setInterval(updateNiftyStatus, 30000);

  // Save Credentials button event
  saveConfigBtn.addEventListener('click', async () => {
    const api_key = apiKeyInput.value.trim();
    const api_secret = apiSecretInput.value.trim();
    const telegram_token = telegramTokenInput.value.trim();
    const telegram_chat_id = telegramChatIdInput.value.trim();
    
    // Alert only if trying to set API key but missing secret, or if everything is blank
    if ((api_key && !api_secret) || (!api_key && api_secret)) {
      alert("Please enter both Kite API Key and Kite API Secret if you want to link Zerodha.");
      return;
    }
    if (!api_key && !api_secret && !telegram_token) {
      alert("Please configure at least one credential (Kite Keys or Telegram Token) to save.");
      return;
    }

    try {
      const response = await fetch(`${BACKEND_URL}/api/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key, api_secret, telegram_token, telegram_chat_id })
      });
      
      const data = await response.json();
      if (data.success) {
        alert("Zerodha configurations saved successfully! Please click 'Log In' to link your account.");
        checkBackendConfig();
      } else {
        alert(`Failed to save config: ${data.error}`);
      }
    } catch (e) {
      alert("Error contacting the Python backend. Make sure backend.py is running!");
    }
  });

  // Test Telegram Alert button event
  testAlertBtn.addEventListener('click', async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/test-telegram`, {
        method: 'POST'
      });
      const data = await response.json();
      if (data.success) {
        alert("✅ Success! Test Telegram Alert request sent. Please check your phone.");
      } else {
        alert(`❌ Failed to send: ${data.message}`);
      }
    } catch (e) {
      alert("Error contacting the Python backend. Make sure backend.py is running!");
    }
  });

  // Login Kite Connect API OAuth initiation
  loginKiteBtn.addEventListener('click', async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/login`);
      if (!response.ok) {
        const error = await response.json();
        alert(error.error || "Failed to generate login URL");
        return;
      }
      const data = await response.json();
      // Open the oauth page in the same window (or redirect)
      window.location.href = data.login_url;
    } catch (e) {
      alert("Failed to connect to the backend server. Verify backend.py status.");
    }
  });

  checkBackendConfig();

  // Periodically refresh Zerodha actual portfolio status
  let portfolioPollInterval = null;
  function startPortfolioPolling() {
    if (portfolioPollInterval) clearInterval(portfolioPollInterval);
    portfolioPollInterval = setInterval(() => {
      if (isKiteAuthenticated) {
        PortfolioController.refreshPortfolio();
      }
    }, 8000); // Poll balance/holdings every 8 seconds
  }

  // Cooldown map and runner for Nifty Strategy trades
  const strategyLastTradeTime = {};

  async function executeNiftyStrategyTrade(assetKey, signal) {
    const now = Date.now();
    if (strategyLastTradeTime[assetKey] && now - strategyLastTradeTime[assetKey] < 300000) {
      return; // 5-minute cooldown per symbol
    }
    strategyLastTradeTime[assetKey] = now;

    const timeStr = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    
    // Add visual card to signals feed
    const signalRow = document.createElement('div');
    signalRow.className = 'signal-row unread';
    const badgeClass = signal.action === 'BUY' ? 'buy' : 'sell';
    
    const priorityBadge = signal.priority === 'HIGH' ? '<span style="color: #ff3366; font-weight: 700; margin-right: 0.25rem;">🔥 [HIGH PRIORITY]</span>' : '';

    signalRow.innerHTML = `
      <div class="signal-details">
        <span class="signal-badge ${badgeClass}">${signal.action}</span>
        <span class="signal-message">
          ${priorityBadge}<strong>${assetKey}</strong> @ ₹${signal.price.toFixed(2)}: ${signal.reason}
        </span>
      </div>
      <span class="signal-time">${timeStr}</span>
    `;

    if (signalsFeed) {
      const emptyState = signalsFeed.querySelector('.signal-empty-state');
      if (emptyState) emptyState.remove();

      signalsFeed.insertBefore(signalRow, signalsFeed.firstChild);

      if (signalsFeed.children.length > 25) {
        signalsFeed.lastChild.remove();
      }
    }

    setTimeout(() => {
      signalRow.classList.remove('unread');
    }, 5000);

    // If Kite is not authenticated, log failure
    if (!isKiteAuthenticated) {
      const logRow = document.createElement('div');
      logRow.className = 'signal-row';
      logRow.innerHTML = `
        <div class="signal-details">
          <span class="signal-badge" style="background: hsla(342, 95%, 55%, 0.15); color: var(--color-sell);">FAILED</span>
          <span class="signal-message" style="color: var(--color-sell);">
            Strategy order skipped: Kite is not authenticated.
          </span>
        </div>
        <span class="signal-time">${timeStr}</span>
      `;
      if (signalsFeed) signalsFeed.insertBefore(logRow, signalsFeed.firstChild);
      return;
    }

    // Prepare rule-mock for placing orders
    const ruleMock = {
      asset: assetKey,
      action: signal.action,
      qty: 1, // Default manual or rule qty
      id: 'NIFTY-STRATEGY'
    };

    // Find any custom quantity from RulesController matching this asset and action
    const matchingRule = RulesController.getRules().find(r => r.asset === assetKey && r.action === signal.action);
    if (matchingRule) {
      ruleMock.qty = matchingRule.qty;
    }

    if (isAutoTrade) {
      executeTrade(ruleMock, signal.price, true, signal.stoploss);
    } else {
      pendingTrade = { rule: ruleMock, price: signal.price, stoploss: signal.stoploss };
      executionBoxEmpty.style.display = 'none';
      executionBoxPrompt.style.display = 'block';
      const priorityHeader = signal.priority === 'HIGH' ? '<div style="color: #ff3366; font-weight: 800; font-size: 0.7rem; margin-bottom: 0.2rem;">🔥 HIGH PRIORITY ALIGNMENT</div>' : '';
      executionPromptText.innerHTML = `
        ${priorityHeader}
        STRATEGY: <span style="color: ${signal.action === 'BUY' ? 'var(--color-buy)' : 'var(--color-sell)'}; font-weight: 700;">${signal.action}</span> 
        <strong>${ruleMock.qty} shares of ${assetKey}</strong> at <strong>₹${signal.price.toFixed(2)}</strong>?<br>
        <small style="color: var(--color-warning); font-weight: 700;">SL will trigger SL-M order at ₹${signal.stoploss.toFixed(2)}</small>
      `;
      SoundController.playAlert();
    }
  }

  // 6. Connect Market Price Ticks to UI
  MarketEngine.onTick((assetKey, currentPrice, currentCandle, allCandles) => {
    if (assetKey === MarketEngine.getActiveAsset()) {
      const assetObj = MarketEngine.getAssets()[assetKey];
      if (chartTitle && assetObj) chartTitle.innerText = `${assetObj.name || assetKey} (${assetKey})`;
      if (statsPrice) statsPrice.innerText = `₹${currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
      if (statsSma9) statsSma9.innerText = currentCandle.sma9 ? `₹${currentCandle.sma9.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : '--';
      if (statsSma21) statsSma21.innerText = currentCandle.sma21 ? `₹${currentCandle.sma21.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : '--';
      if (statsRsi) statsRsi.innerText = currentCandle.rsi ? currentCandle.rsi.toFixed(1) : '--';

      const isUp = currentCandle.close >= currentCandle.open;
      if (statsPrice) statsPrice.className = `chart-stat-val ${isUp ? 'up' : 'down'}`;

      if (chart && typeof chart.setData === 'function') {
        chart.setData(allCandles, assetKey);
      }
    }

    // Evaluate rules
    RulesController.evaluateRules(assetKey, currentPrice, currentCandle, allCandles);

    // Evaluate Nifty Advanced Strategy
    if (niftyStrategyToggle && niftyStrategyToggle.checked) {
      const pElem = document.getElementById('strategyNiftyPoints');
      const rElem = document.getElementById('strategyRangeCandles');
      const minElem = document.getElementById('strategyMinGain');
      const maxElem = document.getElementById('strategyMaxGain');

      const niftyThreshold = pElem ? (parseFloat(pElem.value) || 100) : 100;
      const rangeCandles = rElem ? (parseInt(rElem.value) || 15) : 15;
      const minGain = minElem ? (parseFloat(minElem.value) || 5) : 5;
      const maxGain = maxElem ? (parseFloat(maxElem.value) || 15) : 15;

      const signal = AdvancedStrategy.scanBreakoutRetest({
        assetKey,
        currentPrice,
        candles: allCandles,
        niftyPoints: niftyPointsChange,
        niftyThreshold,
        rangeCandles,
        minGain,
        maxGain
      });

      if (signal) {
        executeNiftyStrategyTrade(assetKey, signal);
      }
    }

    // Update net worth displays
    updatePortfolioUI();
  });

  MarketEngine.onCandleClosed((assetKey, closedCandle, allCandles) => {
    if (assetKey === MarketEngine.getActiveAsset()) {
      chart.setData(allCandles, assetKey);
    }
  });

  // 7. Rule Builder Configurations
  if (ruleIndicator2) {
    ruleIndicator2.addEventListener('change', () => {
      if (staticValueGroup) {
        staticValueGroup.style.display = (ruleIndicator2.value === 'VALUE') ? 'flex' : 'none';
      }
    });
  }

  if (ruleForm) {
    ruleForm.addEventListener('submit', (e) => {
      e.preventDefault();
      
      const asset = ruleAsset ? ruleAsset.value : 'RELIANCE';
      const indicator1 = ruleIndicator1 ? ruleIndicator1.value : 'PRICE';
      const operator = ruleOperator ? ruleOperator.value : '>';
      const indicator2 = ruleIndicator2 ? ruleIndicator2.value : 'VALUE';
      const value = ruleValue ? ruleValue.value : '';
      const action = ruleAction ? ruleAction.value : 'BUY';
      const qty = ruleQty ? ruleQty.value : '1';
      const isOneShot = ruleOneShot ? ruleOneShot.checked : true;

      if (indicator2 === 'VALUE' && value === '') {
        alert("Please specify a static comparison value.");
        return;
      }

      RulesController.addRule({
        asset,
        indicator1,
        operator,
        indicator2,
        value,
        action,
        qty,
        isOneShot
      });

      renderActiveRules();
      ruleForm.reset();
      if (ruleIndicator2) ruleIndicator2.value = 'VALUE';
      if (staticValueGroup) staticValueGroup.style.display = 'flex';
    });
  }

  function renderActiveRules() {
    if (!activeRulesList) return;
    const rules = RulesController.getRules();
    activeRulesList.innerHTML = '';

    if (rules.length === 0) {
      activeRulesList.innerHTML = `
        <div class="rule-empty-state" style="font-size: 0.75rem; color: var(--text-muted); text-align: center; padding: 1rem 0;">
          No active conditions. Create one above!
        </div>`;
      return;
    }

    rules.forEach(rule => {
      const item = document.createElement('div');
      item.className = 'rule-item';
      
      const expression = RulesController.formatRuleExpression(rule);
      const isOneShotText = rule.isOneShot ? '(One-shot)' : '(Continuous)';

      item.innerHTML = `
        <div class="rule-info">
          <div style="font-weight: 700; color: var(--color-cyan); font-size: 0.7rem; text-transform: uppercase;">
            ${rule.asset} ${isOneShotText}
          </div>
          <div class="rule-expression">${expression}</div>
          <span class="rule-action-badge ${rule.action.toLowerCase()}">${rule.action} ${rule.qty} SHARES</span>
        </div>
        <button class="rule-delete" data-id="${rule.id}">&times;</button>
      `;

      item.querySelector('.rule-delete').addEventListener('click', (e) => {
        const id = e.target.getAttribute('data-id');
        RulesController.removeRule(id);
        renderActiveRules();
      });

      activeRulesList.appendChild(item);
    });
  }

  // 8. Connect Rule Engine Signals to Order Handler
  RulesController.onRuleTrigger((rule, triggerPrice) => {
    SoundController.playAlert();

    const date = new Date();
    const timeStr = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const formattedExpression = RulesController.formatRuleExpression(rule);

    const signalRow = document.createElement('div');
    signalRow.className = 'signal-row unread';
    signalRow.innerHTML = `
      <div class="signal-details">
        <span class="signal-badge ${rule.action.toLowerCase()}">${rule.action}</span>
        <span class="signal-message">
          <strong>${rule.asset}</strong> met condition: <em>${formattedExpression}</em> @ ₹${triggerPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })}
        </span>
      </div>
      <span class="signal-time">${timeStr}</span>
    `;

    if (signalsFeed) {
      const emptyState = signalsFeed.querySelector('.signal-empty-state');
      if (emptyState) emptyState.remove();

      signalsFeed.insertBefore(signalRow, signalsFeed.firstChild);

      if (signalsFeed.children.length > 25) {
        signalsFeed.lastChild.remove();
      }
    }

    setTimeout(() => {
      signalRow.classList.remove('unread');
    }, 5000);

    // Only route to Kite if authenticated. Otherwise log failure.
    if (!isKiteAuthenticated) {
      const logRow = document.createElement('div');
      logRow.className = 'signal-row';
      logRow.innerHTML = `
        <div class="signal-details">
          <span class="signal-badge" style="background: hsla(342, 95%, 55%, 0.15); color: var(--color-sell);">FAILED</span>
          <span class="signal-message" style="color: var(--color-sell);">
            Order execution skipped: Kite API is not authenticated. Save credentials and log in first.
          </span>
        </div>
        <span class="signal-time">${timeStr}</span>
      `;
      if (signalsFeed) signalsFeed.insertBefore(logRow, signalsFeed.firstChild);
      renderActiveRules();
      return;
    }

    if (isAutoTrade) {
      executeTrade(rule, triggerPrice, true);
    } else {
      pendingTrade = { rule, price: triggerPrice };
      executionBoxEmpty.style.display = 'none';
      executionBoxPrompt.style.display = 'block';
      executionPromptText.innerHTML = `
        Execute <span style="color: ${rule.action === 'BUY' ? 'var(--color-buy)' : 'var(--color-sell)'}; font-weight: 700;">${rule.action}</span> 
        <strong>${rule.qty} shares of ${rule.asset}</strong> at <strong>₹${triggerPrice.toLocaleString()}</strong> on Zerodha?
      `;
    }

    renderActiveRules();
  });

  async function executeTrade(rule, price, isAuto = false, stoploss = null) {
    let result;
    if (rule.action === 'BUY') {
      result = await PortfolioController.executeBuy(rule.asset, price, rule.qty, isAuto, stoploss);
    } else {
      result = await PortfolioController.executeSell(rule.asset, price, rule.qty, isAuto, stoploss);
    }

    const logRow = document.createElement('div');
    logRow.className = 'signal-row';
    const timeStr = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    
    if (result.success) {
      logRow.innerHTML = `
        <div class="signal-details">
          <span class="signal-badge" style="background: hsla(270, 95%, 65%, 0.15); color: var(--color-purple);">ORDER</span>
          <span class="signal-message" style="color: hsl(210, 40%, 80%);">
            Successfully placed Kite order! ID: ${result.trade.id} (Mode: ${isAuto ? 'AUTO' : 'MANUAL'})
          </span>
        </div>
        <span class="signal-time">${timeStr}</span>
      `;
    } else {
      logRow.innerHTML = `
        <div class="signal-details">
          <span class="signal-badge" style="background: hsla(342, 95%, 55%, 0.15); color: var(--color-sell);">FAILED</span>
          <span class="signal-message" style="color: var(--color-sell);">
            Zerodha Order failed: ${result.reason}
          </span>
        </div>
        <span class="signal-time">${timeStr}</span>
      `;
    }

    if (signalsFeed) {
      signalsFeed.insertBefore(logRow, signalsFeed.firstChild);
    }
  }

  // 9. Manual Execution Prompt events
  approveTradeBtn.addEventListener('click', () => {
    if (pendingTrade) {
      executeTrade(pendingTrade.rule, pendingTrade.price, false, pendingTrade.stoploss);
      clearPendingTrade();
    }
  });

  dismissTradeBtn.addEventListener('click', () => {
    SoundController.playCancel();
    clearPendingTrade();
  });

  function clearPendingTrade() {
    pendingTrade = null;
    executionBoxPrompt.style.display = 'none';
    executionBoxEmpty.style.display = 'flex';
  }

  // 10. Portfolio updates UI connection
  PortfolioController.onUpdate(() => {
    updatePortfolioUI();
  });

  function updatePortfolioUI() {
    const assetsList = MarketEngine.getAssets();
    const currentPrices = {};
    for (const key in assetsList) {
      currentPrices[key] = assetsList[key].price;
    }

    const initialCash = PortfolioController.getCash(); // In real accounts we use current cash as standard base
    const cashVal = PortfolioController.getCash();
    const netWorth = PortfolioController.getNetWorth(currentPrices);

    if (portfolioNetWorth) portfolioNetWorth.innerText = `₹${netWorth.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
    if (portfolioCash) portfolioCash.innerText = `₹${cashVal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

    if (portfolioPL) {
      const plElement = portfolioPL.querySelector('.pl-badge');
      if (plElement) plElement.innerText = `Kite Equity Margin Balance`;
      portfolioPL.className = 'portfolio-pl up';
    }

    // Renders active holdings
    const holdings = PortfolioController.getHoldings();
    if (portfolioHoldings) {
      portfolioHoldings.innerHTML = '';
      const holdingKeys = Object.keys(holdings);
      if (holdingKeys.length === 0) {
        portfolioHoldings.innerHTML = `
          <div class="holding-empty-state" style="font-size: 0.75rem; color: var(--text-muted); padding: 0.5rem 0;">
            No active Zerodha holdings.
          </div>`;
      } else {
        holdingKeys.forEach(symbol => {
          const qty = holdings[symbol].quantity;
          const avgBuy = holdings[symbol].averageBuyPrice;
          const currentPrice = currentPrices[symbol] || holdings[symbol].lastPrice || 0;
          const currentVal = qty * currentPrice;
          const holdingPL = (currentPrice - avgBuy) * qty;
          const holdingPLPercent = avgBuy > 0 ? ((currentPrice - avgBuy) / avgBuy) * 100 : 0;
          const plSign = holdingPL >= 0 ? '+' : '';

          const item = document.createElement('div');
          item.className = 'holding-item';
          item.innerHTML = `
            <div class="holding-asset">${symbol}</div>
            <div style="font-size: 0.7rem; color: ${holdingPL >= 0 ? 'var(--color-buy)' : 'var(--color-sell)'};">
              Avg: ₹${avgBuy.toLocaleString()} &rarr; ${plSign}${holdingPLPercent.toFixed(1)}%
            </div>
            <div class="holding-details">
              <div class="holding-qty">${qty} shares</div>
              <div class="holding-val">₹${currentVal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
            </div>
          `;
          portfolioHoldings.appendChild(item);
        });
      }
    }

    // Render Stats
    const stats = PortfolioController.getStats();
    if (metricTotalTrades) metricTotalTrades.innerText = stats.totalTrades;
    if (metricWinRate) metricWinRate.innerText = `${stats.winRate}%`;
    
    if (metricClosedPL) {
      const plSign = stats.totalClosedPL >= 0 ? '+' : '';
      metricClosedPL.innerText = `${plSign}₹${stats.totalClosedPL.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
      metricClosedPL.style.color = stats.totalClosedPL >= 0 ? 'var(--color-buy)' : 'var(--color-sell)';
    }

    // Render trade history list
    const history = PortfolioController.getTradeHistory();
    if (tradeHistoryList) {
      tradeHistoryList.innerHTML = '';
      if (history.length === 0) {
        tradeHistoryList.innerHTML = `
          <div class="history-empty-state" style="font-size: 0.75rem; color: var(--text-muted); text-align: center; padding-top: 1rem;">
            No orders executed in this session.
          </div>`;
      } else {
        history.forEach(trade => {
          const date = new Date(trade.timestamp);
          const timeStr = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          
          const item = document.createElement('div');
          item.className = `trade-history-item ${trade.type.toLowerCase()}`;
          
          let plContent = '';
          if (trade.type === 'SELL' && trade.pl !== 0) {
            const signStr = trade.pl >= 0 ? '+' : '';
            const upDownClass = trade.pl >= 0 ? 'up' : 'down';
            plContent = `<div class="trade-hist-pl ${upDownClass}">${signStr}₹${trade.pl.toLocaleString()}</div>`;
          }

          const modeBadge = trade.auto ? 'A' : 'M';

          item.innerHTML = `
            <div class="trade-hist-left">
              <div class="trade-hist-title">
                ${trade.type} ${trade.qty} ${trade.asset} 
                <span title="${trade.auto ? 'Automated execution' : 'Manual execution'}">[${modeBadge}]</span>
              </div>
              <div class="trade-hist-time">${timeStr}</div>
            </div>
            <div class="trade-hist-right">
              <div class="trade-hist-price">₹${trade.price.toLocaleString()}</div>
              ${plContent}
            </div>
          `;
          tradeHistoryList.appendChild(item);
        });
      }
    }

    if (chart && typeof chart.setTrades === 'function') {
      chart.setTrades(history);
    }
  }

  // 11. Search and Register New NSE Tickers Dynamically
  const addAssetInput = document.getElementById('addAssetInput');
  const addAssetBtn = document.getElementById('addAssetBtn');

  async function handleAddAsset() {
    const symbol = addAssetInput.value.trim().toUpperCase();
    if (!symbol) return;
    
    const options = Array.from(assetSelect.options).map(opt => opt.value);
    if (options.includes(symbol)) {
      alert(`${symbol} is already registered in the list.`);
      addAssetInput.value = '';
      return;
    }
    
    addAssetBtn.innerText = 'Loading...';
    addAssetBtn.disabled = true;
    
    try {
      const success = await MarketEngine.addAsset(symbol);
      if (success) {
        // Append option to Header Asset Selector dropdown
        const newOpt = document.createElement('option');
        newOpt.value = symbol;
        newOpt.innerText = `${symbol} (NSE:${symbol})`;
        assetSelect.appendChild(newOpt);
        
        // Append option to Condition Builder Asset Selector dropdown
        const ruleOpt = document.createElement('option');
        ruleOpt.value = symbol;
        ruleOpt.innerText = symbol;
        ruleAsset.appendChild(ruleOpt);
        
        // Select the newly loaded stock
        assetSelect.value = symbol;
        await MarketEngine.selectAsset(symbol);
        
        addAssetInput.value = '';
      } else {
        alert(`Failed to load data for ${symbol}. Double-check that it is a valid NSE stock ticker.`);
      }
    } catch (e) {
      alert(`Error registering stock: ${e}`);
    } finally {
      addAssetBtn.innerText = '+ Add';
      addAssetBtn.disabled = false;
    }
  }

  addAssetBtn.addEventListener('click', handleAddAsset);
  addAssetInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      handleAddAsset();
      searchSuggestions.style.display = 'none';
    }
  });

  // Autocomplete search suggestions logic
  const searchSuggestions = document.getElementById('searchSuggestions');
  let searchTimeout = null;

  addAssetInput.addEventListener('input', () => {
    if (searchTimeout) clearTimeout(searchTimeout);
    
    const query = addAssetInput.value.trim();
    if (query.length < 2) {
      searchSuggestions.style.display = 'none';
      searchSuggestions.innerHTML = '';
      return;
    }
    
    searchTimeout = setTimeout(async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/market/search?q=${encodeURIComponent(query)}`);
        const suggestions = await response.json();
        
        if (suggestions.length === 0) {
          searchSuggestions.style.display = 'none';
          searchSuggestions.innerHTML = '';
          return;
        }
        
        searchSuggestions.innerHTML = '';
        suggestions.forEach(item => {
          const div = document.createElement('div');
          div.className = 'suggestion-item';
          div.innerHTML = `
            <div style="font-weight: bold; color: var(--color-cyan); font-size: 0.75rem;">${item.symbol}</div>
            <div style="font-size: 0.65rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${item.name}</div>
          `;
          
          div.addEventListener('click', () => {
            addAssetInput.value = item.symbol;
            handleAddAsset();
            searchSuggestions.style.display = 'none';
          });
          searchSuggestions.appendChild(div);
        });
        searchSuggestions.style.display = 'block';
      } catch (err) {
        console.warn("Error fetching search suggestions", err);
      }
    }, 250);
  });

  // Hide suggestions when clicking outside
  document.addEventListener('click', (e) => {
    if (e.target !== addAssetInput && e.target !== searchSuggestions && !searchSuggestions.contains(e.target)) {
      searchSuggestions.style.display = 'none';
    }
  });

  // 12. Connect Header controls
  assetSelect.addEventListener('change', (e) => {
    const nextAsset = e.target.value;
    MarketEngine.selectAsset(nextAsset);
    clearPendingTrade();
  });

  timeframeSelect.addEventListener('change', (e) => {
    const nextTimeframe = e.target.value;
    MarketEngine.setTimeframe(nextTimeframe);
  });

  // 12. Connect Auto-Trade Toggle
  autoTradeToggle.addEventListener('change', () => {
    isAutoTrade = autoTradeToggle.checked;
    if (isAutoTrade) {
      modeDescription.innerHTML = `
        <span style="color: var(--color-cyan); font-weight: 700;">Active:</span> Orders will execute instantly on Zerodha on condition match.
      `;
      clearPendingTrade();
    } else {
      modeDescription.innerHTML = `
        Disabled: Triggered conditions will create signals. You must manually approve execution.
      `;
    }
  });

  // 12. Connect Nifty Strategy Toggle
  niftyStrategyToggle.addEventListener('change', () => {
    const active = niftyStrategyToggle.checked;
    niftyStrategySettings.style.display = active ? 'flex' : 'none';
  });

  // 2-Page View Switcher Handlers
  const navPage1 = document.getElementById('navPage1');
  const navPage2 = document.getElementById('navPage2');
  const page1View = document.getElementById('page1View');
  const page2View = document.getElementById('page2View');

  if (navPage1 && navPage2 && page1View && page2View) {
    navPage1.addEventListener('click', () => {
      page1View.style.display = 'flex';
      page2View.style.display = 'none';
      navPage1.className = 'btn';
      navPage1.style.cssText = 'padding: 0.45rem 0.9rem; border-radius: 6px; font-weight: 700; font-size: 0.75rem; cursor: pointer; border: 1px solid var(--color-cyan); background: var(--color-cyan-bg); color: var(--color-cyan); text-transform: uppercase;';
      navPage2.className = 'btn btn-secondary';
      navPage2.style.cssText = 'padding: 0.45rem 0.9rem; border-radius: 6px; font-weight: 700; font-size: 0.75rem; cursor: pointer; border: 1px solid var(--border-color); color: var(--text-secondary); text-transform: uppercase;';
    });

    navPage2.addEventListener('click', () => {
      page1View.style.display = 'none';
      page2View.style.display = 'flex';
      navPage2.className = 'btn';
      navPage2.style.cssText = 'padding: 0.45rem 0.9rem; border-radius: 6px; font-weight: 700; font-size: 0.75rem; cursor: pointer; border: 1px solid var(--color-purple); background: var(--color-purple-bg); color: var(--color-purple); text-transform: uppercase;';
      navPage1.className = 'btn btn-secondary';
      navPage1.style.cssText = 'padding: 0.45rem 0.9rem; border-radius: 6px; font-weight: 700; font-size: 0.75rem; cursor: pointer; border: 1px solid var(--border-color); color: var(--text-secondary); text-transform: uppercase;';
    });
  }

  // --- 13. NSE Auto-Scanner Tab Control & Signal Fetching ---
  // --- 13. NSE Auto-Scanner Tab Controls & Signal Fetching ---
  const tabAlertsLog = document.getElementById('tabAlertsLog');
  const tabNseScanner = document.getElementById('tabNseScanner');
  const tabWarningScanner = document.getElementById('tabWarningScanner');
  const scannerSignalsFeed = document.getElementById('scannerSignalsFeed');
  const warningSignalsFeed = document.getElementById('warningSignalsFeed');

  const tabAiAssistant = document.getElementById('tabAiAssistant');
  const aiAssistantFeed = document.getElementById('aiAssistantFeed');
  const aiChatLog = document.getElementById('aiChatLog');
  const aiChatInput = document.getElementById('aiChatInput');
  const aiSendBtn = document.getElementById('aiSendBtn');

  if (tabAlertsLog) {
    tabAlertsLog.addEventListener('click', () => {
      tabAlertsLog.style.borderBottom = '2px solid var(--color-cyan)';
      tabAlertsLog.style.color = 'var(--text-primary)';
      if (tabNseScanner) { tabNseScanner.style.borderBottom = 'none'; tabNseScanner.style.color = 'var(--text-muted)'; }
      if (tabWarningScanner) { tabWarningScanner.style.borderBottom = 'none'; tabWarningScanner.style.color = 'var(--text-muted)'; }
      if (tabAiAssistant) { tabAiAssistant.style.borderBottom = 'none'; tabAiAssistant.style.color = 'var(--text-muted)'; }
      
      if (signalsFeed) signalsFeed.style.display = 'block';
      if (scannerSignalsFeed) scannerSignalsFeed.style.display = 'none';
      if (warningSignalsFeed) warningSignalsFeed.style.display = 'none';
      if (aiAssistantFeed) aiAssistantFeed.style.display = 'none';
      if (forceScanBtn) forceScanBtn.style.display = 'none';
    });
  }

  if (tabNseScanner) {
    tabNseScanner.addEventListener('click', () => {
      tabNseScanner.style.borderBottom = '2px solid var(--color-cyan)';
      tabNseScanner.style.color = 'var(--text-primary)';
      if (tabAlertsLog) { tabAlertsLog.style.borderBottom = 'none'; tabAlertsLog.style.color = 'var(--text-muted)'; }
      if (tabWarningScanner) { tabWarningScanner.style.borderBottom = 'none'; tabWarningScanner.style.color = 'var(--text-muted)'; }
      if (tabAiAssistant) { tabAiAssistant.style.borderBottom = 'none'; tabAiAssistant.style.color = 'var(--text-muted)'; }
      
      if (signalsFeed) signalsFeed.style.display = 'none';
      if (scannerSignalsFeed) scannerSignalsFeed.style.display = 'block';
      if (warningSignalsFeed) warningSignalsFeed.style.display = 'none';
      if (aiAssistantFeed) aiAssistantFeed.style.display = 'none';
      if (forceScanBtn) forceScanBtn.style.display = 'inline-block';
    });
  }

  if (tabWarningScanner) {
    tabWarningScanner.addEventListener('click', () => {
      tabWarningScanner.style.borderBottom = '2px solid var(--color-warning)';
      tabWarningScanner.style.color = 'var(--text-primary)';
      if (tabAlertsLog) { tabAlertsLog.style.borderBottom = 'none'; tabAlertsLog.style.color = 'var(--text-muted)'; }
      if (tabNseScanner) { tabNseScanner.style.borderBottom = 'none'; tabNseScanner.style.color = 'var(--text-muted)'; }
      if (tabAiAssistant) { tabAiAssistant.style.borderBottom = 'none'; tabAiAssistant.style.color = 'var(--text-muted)'; }
      
      if (signalsFeed) signalsFeed.style.display = 'none';
      if (scannerSignalsFeed) scannerSignalsFeed.style.display = 'none';
      if (warningSignalsFeed) warningSignalsFeed.style.display = 'block';
      if (aiAssistantFeed) aiAssistantFeed.style.display = 'none';
      if (forceScanBtn) forceScanBtn.style.display = 'inline-block';
    });
  }

  if (tabAiAssistant) {
    tabAiAssistant.addEventListener('click', () => {
      tabAiAssistant.style.borderBottom = '2px solid var(--color-purple)';
      tabAiAssistant.style.color = 'var(--text-primary)';
      if (tabAlertsLog) { tabAlertsLog.style.borderBottom = 'none'; tabAlertsLog.style.color = 'var(--text-muted)'; }
      if (tabNseScanner) { tabNseScanner.style.borderBottom = 'none'; tabNseScanner.style.color = 'var(--text-muted)'; }
      if (tabWarningScanner) { tabWarningScanner.style.borderBottom = 'none'; tabWarningScanner.style.color = 'var(--text-muted)'; }
      
      if (signalsFeed) signalsFeed.style.display = 'none';
      if (scannerSignalsFeed) scannerSignalsFeed.style.display = 'none';
      if (warningSignalsFeed) warningSignalsFeed.style.display = 'none';
      if (aiAssistantFeed) aiAssistantFeed.style.display = 'flex';
      if (forceScanBtn) forceScanBtn.style.display = 'none';
    });
  }

  async function handleAiQuery(questionText) {
    if (!questionText) return;
    const userDiv = document.createElement('div');
    userDiv.style.cssText = 'align-self: flex-end; background: hsla(223, 20%, 15%, 0.9); border-right: 3px solid var(--color-cyan); padding: 0.4rem 0.6rem; border-radius: 4px 0 0 4px; max-width: 85%;';
    userDiv.innerHTML = `💬 <b>You:</b> ${questionText}`;
    aiChatLog.appendChild(userDiv);
    
    const loadingDiv = document.createElement('div');
    loadingDiv.style.cssText = 'background: hsla(270, 95%, 65%, 0.15); border-left: 3px solid var(--color-purple); padding: 0.4rem 0.6rem; border-radius: 0 4px 4px 0; max-width: 85%;';
    loadingDiv.innerHTML = `🤖 <i>Thinking...</i>`;
    aiChatLog.appendChild(loadingDiv);
    aiChatLog.scrollTop = aiChatLog.scrollHeight;
    
    try {
      const res = await fetch(`${BACKEND_URL}/api/ai-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: questionText })
      });
      const data = await res.json();
      loadingDiv.innerHTML = data.reply || `🤖 Sorry, I could not process that query.`;
    } catch (e) {
      loadingDiv.innerHTML = `🤖 Error connecting to AI backend. Make sure backend.py is running!`;
    }
    aiChatLog.scrollTop = aiChatLog.scrollHeight;
  }

  if (aiSendBtn) {
    aiSendBtn.addEventListener('click', () => {
      const q = aiChatInput.value.trim();
      if (q) {
        aiChatInput.value = '';
        handleAiQuery(q);
      }
    });
  }

  if (aiChatInput) {
    aiChatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const q = aiChatInput.value.trim();
        if (q) {
          aiChatInput.value = '';
          handleAiQuery(q);
        }
      }
    });
  }

  document.querySelectorAll('.ai-chip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = btn.getAttribute('data-q');
      handleAiQuery(q);
    });
  });

  forceScanBtn.addEventListener('click', async () => {
    forceScanBtn.disabled = true;
    forceScanBtn.innerText = '⚡ SCANNING...';
    
    try {
      const response = await fetch(`${BACKEND_URL}/api/signals/scan-now`, {
        method: 'POST'
      });
      const data = await response.json();
      if (data.success) {
        await fetchScannedSignals();
        alert(`Full scan of Zerodha NSE stocks completed! Found ${data.breakout.length} breakout setup(s) & ${data.warning.length} warning signal(s).`);
      } else {
        alert("Full scan failed. Please check if backend.py is running.");
      }
    } catch (e) {
      alert("Error contacting the scanning server. Make sure backend.py is running!");
    } finally {
      forceScanBtn.disabled = false;
      forceScanBtn.innerText = '⚡ SCAN NOW';
    }
  });

  if (toggleAutoScanCheckbox) {
    toggleAutoScanCheckbox.addEventListener('change', async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/signals/scanner-toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'breakout', enabled: toggleAutoScanCheckbox.checked })
        });
        const data = await response.json();
        if (data.success) {
          toggleAutoScanCheckbox.checked = !!data.breakout_enabled;
        }
      } catch (e) {
        console.error("Failed to toggle breakout scanner:", e);
      }
    });
  }

  if (toggleWarningScanCheckbox) {
    toggleWarningScanCheckbox.addEventListener('change', async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/signals/scanner-toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'warning', enabled: toggleWarningScanCheckbox.checked })
        });
        const data = await response.json();
        if (data.success) {
          toggleWarningScanCheckbox.checked = !!data.warning_enabled;
        }
      } catch (e) {
        console.error("Failed to toggle warning scanner:", e);
      }
    });
  }

  // Load scanner toggle states on startup
  (async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/signals/scanner-status`);
      const data = await response.json();
      if (toggleAutoScanCheckbox) toggleAutoScanCheckbox.checked = !!data.breakout_enabled;
      if (toggleWarningScanCheckbox) toggleWarningScanCheckbox.checked = !!data.warning_enabled;
    } catch (e) {
      console.error("Failed to fetch scanner status on load:", e);
    }
  })();

  // 14. Scan Single Ticker Handler
  singleScanBtn.addEventListener('click', async () => {
    const rawSymbol = singleScanInput.value.trim();
    if (!rawSymbol) {
      alert("Please enter a stock symbol (e.g. SBIN)");
      return;
    }
    
    const symbol = rawSymbol.toUpperCase();
    singleScanBtn.disabled = true;
    singleScanBtn.innerText = 'SCANNING...';
    
    try {
      const singleScanStrategyMode = document.getElementById('singleScanStrategyMode');
      const strategy_type = singleScanStrategyMode ? singleScanStrategyMode.value : 'BOTH';
      const response = await fetch(`${BACKEND_URL}/api/signals/scan-single`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, strategy_type })
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        alert(`Failed to scan: ${errorData.error}`);
        return;
      }
      
      const data = await response.json();
      const analysis = data.analysis;
      const signal = data.signal;
      
      // Auto-add and load on chart for visibility
      const selectOptions = Array.from(assetSelect.options).map(opt => opt.value);
      if (!selectOptions.includes(symbol)) {
        const success = await MarketEngine.addAsset(symbol);
        if (success) {
          if (assetSelect) {
            const opt1 = document.createElement('option');
            opt1.value = symbol;
            opt1.innerText = `${symbol} (NSE:${symbol})`;
            assetSelect.appendChild(opt1);
          }
          
          if (ruleAsset) {
            const opt2 = document.createElement('option');
            opt2.value = symbol;
            opt2.innerText = symbol;
            ruleAsset.appendChild(opt2);
          }
        }
      }
      assetSelect.value = symbol;
      await MarketEngine.selectAsset(symbol);
      
      // Formulate strategy validation details
      let detailMsg = `📊 --- SCAN RESULTS: ${symbol} ---\n`;
      detailMsg += `• Current Price: ₹${analysis.current_price.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
      detailMsg += `• 20-candle consolidation range: ₹${analysis.range_low.toFixed(2)} - ₹${analysis.range_high.toFixed(2)} (Width: ${analysis.range_width_pct.toFixed(2)}%)\n`;
      detailMsg += `• Yesterday's daily return: ${analysis.yesterday_gain.toFixed(2)}% (Limit: <= 12%)\n`;
      detailMsg += `• Weekly return: ${analysis.weekly_gain.toFixed(2)}% (Limit: <= 20%)\n`;
      detailMsg += `• Nifty Change: ${analysis.nifty_change >= 0 ? '+' : ''}${analysis.nifty_change.toFixed(2)} pts\n`;

      // Warning Sign Analysis Details
      if (analysis.warning_info) {
        const winfo = analysis.warning_info;
        detailMsg += `\n⚠️ --- PROFIT BOOKING WARNING ANALYSIS ---\n`;
        detailMsg += `• Status: ${winfo.status} (${winfo.count}/7 Signs Detected)\n`;
        if (winfo.count > 0) {
          winfo.triggers.forEach(trig => {
            detailMsg += `  - ⚠️ ${trig}\n`;
          });
        } else {
          detailMsg += `  - 🟢 SAFE: No profit-booking warning signs detected.\n`;
        }
      }
      detailMsg += `\n`;

      if (signal) {
        detailMsg += `🎯 [ACTIVE SIGNAL FOUND!]\n`;
        detailMsg += `Action: ${signal.action}\n`;
        detailMsg += `Recommended Entry: ₹${signal.price.toFixed(2)}\n`;
        detailMsg += `🛡️ Anti-Hunt Stop Loss: ₹${signal.stoploss.toFixed(2)}\n`;
        const t1Str = signal.target1 ? `₹${signal.target1.toFixed(2)}` : '--';
        const t2Str = signal.target2 ? `₹${signal.target2.toFixed(2)}` : '--';
        const t3Str = signal.target3 ? `₹${signal.target3.toFixed(2)}` : '--';
        
        detailMsg += `🎯 Target 1 (30-Min Candle S/R): ${t1Str}\n`;
        detailMsg += `🎯 Target 2 (1-Hour Candle S/R): ${t2Str}\n`;
        detailMsg += `🎯 Target 3 (4-Hour Candle S/R): ${t3Str}\n`;
        detailMsg += `Reason: ${signal.reason}\n\n`;
        detailMsg += `This signal has been loaded into your order panel and texted to your Telegram bot!`;
        
        // Pop manual trade confirmation overlay
        pendingTrade = {
          rule: {
            asset: symbol,
            action: signal.action,
            qty: 1,
            id: 'MANUAL-SCAN'
          },
          price: signal.price,
          stoploss: signal.stoploss,
          target: signal.target
        };
        
        if (executionBoxEmpty) executionBoxEmpty.style.display = 'none';
        if (executionBoxPrompt) executionBoxPrompt.style.display = 'block';
        if (executionPromptText) {
          executionPromptText.innerHTML = `
            <div style="color: var(--color-cyan); font-weight: 700; font-size: 0.7rem; margin-bottom: 0.2rem;">🎯 STRATEGY SCAN SIGNAL</div>
            Execute ${signal.action} 1 share of ${symbol} @ ₹${signal.price.toFixed(2)}?<br>
            <span style="font-size: 0.65rem; color: #4ade80;">🎯 T1 (30m): ${t1Str} | T2 (1h): ${t2Str} | T3 (4h): ${t3Str}</span><br>
            <span style="font-size: 0.65rem; color: #f43f5e;">🛡️ Anti-Hunt SL: ₹${signal.stoploss.toFixed(2)}</span>
          `;
        }
        
        // Play notification sound
        if (typeof SoundController !== 'undefined') SoundController.playAlert();
      } else {
        detailMsg += `❌ [NO ACTIVE SIGNAL]\n`;
        detailMsg += `The price does not meet breakout/breakdown + retest rules for ${symbol} right now.`;
      }
      
      alert(detailMsg);
      
    } catch (e) {
      console.error("Scan error details:", e);
      alert(`Scanning Error: ${e.message || e}`);
    } finally {
      singleScanBtn.disabled = false;
      singleScanBtn.innerText = 'SCAN';
    }
  });

  const seenScannerSignals = new Set();

  async function fetchScannedSignals() {
    try {
      const response = await fetch(`${BACKEND_URL}/api/signals/scanned`);
      if (!response.ok) return;
      const resData = await response.json();
      
      const breakoutSignals = Array.isArray(resData) ? resData : (resData.breakout || []);
      const warningSignals = Array.isArray(resData) ? [] : (resData.warning || []);

      // 1. Render Breakout Signals
      if (scannerSignalsFeed) {
        if (breakoutSignals.length === 0) {
          scannerSignalsFeed.innerHTML = `
            <div class="signal-empty-state" style="font-size: 0.75rem; color: var(--text-muted); text-align: center; padding-top: 2rem;">
              No active breakout/retest signals found yet.<br>
              <span style="font-size: 0.65rem; opacity: 0.8;">The background thread downloads and scans 2700+ NSE stocks every 15 minutes.</span>
            </div>
          `;
        } else {
          scannerSignalsFeed.innerHTML = '';
          breakoutSignals.forEach(sig => {
            renderSignalRow(sig, scannerSignalsFeed);
          });
        }
      }

      // 2. Render Warning Signals
      if (warningSignalsFeed) {
        if (warningSignals.length === 0) {
          warningSignalsFeed.innerHTML = `
            <div class="signal-empty-state" style="font-size: 0.75rem; color: var(--text-muted); text-align: center; padding-top: 2rem;">
              No profit booking warning signals found on +3% to +16% rally stocks.<br>
              <span style="font-size: 0.65rem; opacity: 0.8;">Only stocks with +3% to +16% gain are scanned for warning signs.</span>
            </div>
          `;
        } else {
          warningSignalsFeed.innerHTML = '';
          warningSignals.forEach(sig => {
            renderSignalRow(sig, warningSignalsFeed);
          });
        }
      }
    } catch (e) {
      console.warn("Error fetching scanned signals", e);
    }
  }

  function renderSignalRow(sig, container) {
    const row = document.createElement('div');
    row.className = 'signal-row';
    row.style.cursor = 'pointer';
    row.style.transition = 'background 0.2s';
    
    const isWarning = sig.action === 'WARNING_SELL';
    const badgeClass = isWarning ? 'sell' : (sig.action === 'BUY' ? 'buy' : 'sell');
    const badgeText = isWarning ? '⚠️ WARNING' : sig.action;
    const priorityBadge = sig.priority === 'HIGH' ? '<span style="color: #ff3366; font-weight: 700; margin-right: 0.25rem;">🔥 [HIGH]</span>' : '';
    
    row.innerHTML = `
      <div class="signal-details">
        <span class="signal-badge ${badgeClass}" style="${isWarning ? 'background: #f59e0b; color: black; font-weight: 800;' : ''}">${badgeText}</span>
        <span class="signal-message">
          ${priorityBadge}<strong>${sig.symbol}</strong> @ ₹${sig.price.toFixed(2)}: ${sig.reason}
        </span>
      </div>
      <span class="signal-time">Live Scanned</span>
    `;
    
    row.addEventListener('click', async () => {
      const selectOptions = Array.from(assetSelect.options).map(opt => opt.value);
      if (!selectOptions.includes(sig.symbol)) {
        const success = await MarketEngine.addAsset(sig.symbol);
        if (success) {
          if (assetSelect) {
            const opt1 = document.createElement('option');
            opt1.value = sig.symbol;
            opt1.innerText = `${sig.symbol} (NSE:${sig.symbol})`;
            assetSelect.appendChild(opt1);
          }
          if (ruleAsset) {
            const opt2 = document.createElement('option');
            opt2.value = sig.symbol;
            opt2.innerText = sig.symbol;
            ruleAsset.appendChild(opt2);
          }
        }
      }
      assetSelect.value = sig.symbol;
      await MarketEngine.selectAsset(sig.symbol);
    });
    
    container.appendChild(row);
  }

  // Poll scanned signals every 10 seconds
  setInterval(fetchScannedSignals, 10000);
  setTimeout(fetchScannedSignals, 5000); // initial load

  setTimeout(() => {
    chart.resize();
  }, 1500);
// End of main script
