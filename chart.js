// Canvas Trading Chart
// Renders financial candles, indicator lines, volume, trade markers, and crosshairs.
// Declared globally for direct use.

class TradingChart {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    
    this.candles = [];
    this.trades = [];
    this.activeAsset = '';
    
    // Layout parameters
    this.paddingRight = 65;
    this.paddingBottom = 25;
    this.paddingTop = 15;
    this.paddingLeft = 10;
    
    // Viewport settings
    this.visibleCandlesCount = 50;
    
    // Interactive mouse state
    this.mouse = { x: null, y: null, active: false };
    
    this.setupListeners();
    this.resize();
  }

  setupListeners() {
    window.addEventListener('resize', () => this.resize());
    
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) * (this.canvas.width / rect.width);
      this.mouse.y = (e.clientY - rect.top) * (this.canvas.height / rect.height);
      this.mouse.active = true;
      this.draw();
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.mouse.active = false;
      this.draw();
    });
  }

  resize() {
    if (!this.canvas) return;
    const parent = this.canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = parent.clientWidth * dpr;
    this.canvas.height = parent.clientHeight * dpr;
    this.canvas.style.width = parent.clientWidth + 'px';
    this.canvas.style.height = parent.clientHeight + 'px';
    this.ctx.scale(dpr, dpr);
    this.draw();
  }

  setData(candles, activeAsset) {
    this.candles = candles || [];
    this.activeAsset = activeAsset;
    this.draw();
  }

  setTrades(trades) {
    this.trades = trades || [];
    this.draw();
  }

  draw() {
    if (!this.canvas || this.candles.length === 0) return;

    const width = this.canvas.width / (window.devicePixelRatio || 1);
    const height = this.canvas.height / (window.devicePixelRatio || 1);
    const ctx = this.ctx;

    ctx.clearRect(0, 0, width, height);

    // Calculate plotting dimensions
    const plotWidth = width - this.paddingLeft - this.paddingRight;
    const plotHeight = height - this.paddingTop - this.paddingBottom;

    // Get visible slice of candles
    const totalCandles = this.candles.length;
    const startIdx = Math.max(0, totalCandles - this.visibleCandlesCount);
    const visibleCandles = this.candles.slice(startIdx);
    const visibleCount = visibleCandles.length;

    // Find min and max price inside visible candles to scale Y-axis
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVolume = 0;

    visibleCandles.forEach(c => {
      minPrice = Math.min(minPrice, c.low);
      maxPrice = Math.max(maxPrice, c.high);
      
      // Also scale Y for SMA lines if they exist
      if (c.sma9) {
        minPrice = Math.min(minPrice, c.sma9);
        maxPrice = Math.max(maxPrice, c.sma9);
      }
      if (c.sma21) {
        minPrice = Math.min(minPrice, c.sma21);
        maxPrice = Math.max(maxPrice, c.sma21);
      }
      
      maxVolume = Math.max(maxVolume, c.volume);
    });

    // Add small buffer to top and bottom of prices (5% padding)
    const priceRange = maxPrice - minPrice || 1;
    minPrice -= priceRange * 0.05;
    maxPrice += priceRange * 0.05;

    // Grid coordinates conversion
    const getX = (idx) => this.paddingLeft + (idx * (plotWidth / (this.visibleCandlesCount - 1)));
    const getY = (price) => this.paddingTop + plotHeight - ((price - minPrice) / (maxPrice - minPrice) * plotHeight);

    // 1. Draw Grid Lines
    ctx.strokeStyle = 'hsla(223, 20%, 20%, 0.35)';
    ctx.lineWidth = 1;
    ctx.font = '10px "Plus Jakarta Sans"';
    ctx.fillStyle = '#657b83';

    // Horizontal grid lines and price labels
    const gridCount = 5;
    for (let i = 0; i <= gridCount; i++) {
      const price = minPrice + (i * (maxPrice - minPrice) / gridCount);
      const y = getY(price);
      
      ctx.beginPath();
      ctx.moveTo(this.paddingLeft, y);
      ctx.lineTo(this.paddingLeft + plotWidth, y);
      ctx.stroke();

      // Right y-axis labels
      ctx.fillStyle = 'hsl(215, 12%, 50%)';
      ctx.fillText(price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), width - this.paddingRight + 8, y + 3);
    }

    // Vertical grid lines and time labels
    const timeGridInterval = Math.max(1, Math.floor(visibleCount / 5));
    visibleCandles.forEach((candle, i) => {
      if (i % timeGridInterval === 0) {
        const x = getX(i);
        ctx.beginPath();
        ctx.moveTo(x, this.paddingTop);
        ctx.lineTo(x, this.paddingTop + plotHeight);
        ctx.stroke();

        // X-axis time label (hh:mm:ss)
        const date = new Date(candle.time);
        const timeStr = date.toLocaleTimeString(undefined, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        ctx.fillStyle = 'hsl(215, 12%, 50%)';
        ctx.fillText(timeStr, x - 20, height - 8);
      }
    });

    // 2. Draw Volume Bars (Bottom 15% of chart)
    visibleCandles.forEach((c, i) => {
      const x = getX(i);
      const volHeight = (c.volume / (maxVolume || 1)) * (plotHeight * 0.15);
      const y = this.paddingTop + plotHeight - volHeight;
      const barWidth = Math.max(1.5, (plotWidth / this.visibleCandlesCount) * 0.6);

      ctx.fillStyle = c.close >= c.open ? 'hsla(145, 95%, 45%, 0.15)' : 'hsla(342, 95%, 55%, 0.15)';
      ctx.fillRect(x - barWidth / 2, y, barWidth, volHeight);
    });

    // 3. Draw SMA 21 (Long-term indicator, purple line)
    ctx.beginPath();
    let hasSma21Point = false;
    visibleCandles.forEach((c, i) => {
      if (c.sma21) {
        const x = getX(i);
        const y = getY(c.sma21);
        if (!hasSma21Point) {
          ctx.moveTo(x, y);
          hasSma21Point = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
    });
    ctx.strokeStyle = 'hsl(270, 95%, 65%)'; // Neon Purple
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 4. Draw SMA 9 (Short-term indicator, cyan line)
    ctx.beginPath();
    let hasSma9Point = false;
    visibleCandles.forEach((c, i) => {
      if (c.sma9) {
        const x = getX(i);
        const y = getY(c.sma9);
        if (!hasSma9Point) {
          ctx.moveTo(x, y);
          hasSma9Point = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
    });
    ctx.strokeStyle = 'hsl(195, 100%, 50%)'; // Neon Cyan
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 5. Draw Candlesticks
    visibleCandles.forEach((c, i) => {
      const x = getX(i);
      const yOpen = getY(c.open);
      const yClose = getY(c.close);
      const yHigh = getY(c.high);
      const yLow = getY(c.low);
      const isGreen = c.close >= c.open;

      // Stick shadow
      ctx.strokeStyle = isGreen ? 'hsl(145, 95%, 45%)' : 'hsl(342, 95%, 55%)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();

      // Body block
      const bodyWidth = Math.max(3, (plotWidth / this.visibleCandlesCount) * 0.7);
      const bodyHeight = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillStyle = isGreen ? 'hsl(145, 95%, 45%)' : 'hsl(342, 95%, 55%)';
      ctx.fillRect(x - bodyWidth / 2, Math.min(yOpen, yClose), bodyWidth, bodyHeight);
    });

    // 6. Draw Buy/Sell Signal Flags on Chart
    const visibleStartTime = visibleCandles[0].time;
    const candlePeriodMs = MarketEngine.getCandleDuration();

    this.trades.forEach(trade => {
      if (trade.asset !== this.activeAsset) return;

      // Find if this trade happened within our visible timeline
      const tradeTime = trade.timestamp;
      if (tradeTime < visibleStartTime) return;

      // Estimate corresponding candle index
      // Since candles tick at an interval, we map the trade timestamp to closest candle index
      let closestCandleIdx = -1;
      let minDiff = Infinity;

      visibleCandles.forEach((c, index) => {
        const diff = Math.abs(c.time - tradeTime);
        if (diff < minDiff && diff < (candlePeriodMs * 1.5)) {
          minDiff = diff;
          closestCandleIdx = index;
        }
      });

      if (closestCandleIdx !== -1) {
        const x = getX(closestCandleIdx);
        const candle = visibleCandles[closestCandleIdx];

        if (trade.type === 'BUY') {
          // Draw Green Triangle pointing UP below the candle's low
          const y = getY(candle.low) + 12;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - 5, y + 8);
          ctx.lineTo(x + 5, y + 8);
          ctx.closePath();
          ctx.fillStyle = 'hsl(145, 95%, 45%)';
          ctx.fill();

          ctx.fillStyle = 'hsl(145, 95%, 45%)';
          ctx.fillText("B", x - 3, y + 17);
        } else {
          // Draw Red Triangle pointing DOWN above the candle's high
          const y = getY(candle.high) - 12;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - 5, y - 8);
          ctx.lineTo(x + 5, y - 8);
          ctx.closePath();
          ctx.fillStyle = 'hsl(342, 95%, 55%)';
          ctx.fill();

          ctx.fillStyle = 'hsl(342, 95%, 55%)';
          ctx.fillText("S", x - 3, y - 12);
        }
      }
    });

    // 7. Interactive Crosshairs / Tooltips
    if (this.mouse.active && this.mouse.x >= this.paddingLeft && this.mouse.x <= this.paddingLeft + plotWidth) {
      // Find closest candle index based on mouse X
      const candleStep = plotWidth / (this.visibleCandlesCount - 1);
      const relativeX = this.mouse.x - this.paddingLeft;
      const hoverIdx = Math.round(relativeX / candleStep);

      if (hoverIdx >= 0 && hoverIdx < visibleCount) {
        const candle = visibleCandles[hoverIdx];
        const xVal = getX(hoverIdx);

        // Draw vertical crosshair line
        ctx.strokeStyle = 'hsla(195, 100%, 50%, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xVal, this.paddingTop);
        ctx.lineTo(xVal, this.paddingTop + plotHeight);
        ctx.stroke();

        // Draw horizontal crosshair line
        if (this.mouse.y >= this.paddingTop && this.mouse.y <= this.paddingTop + plotHeight) {
          ctx.beginPath();
          ctx.moveTo(this.paddingLeft, this.mouse.y);
          ctx.lineTo(this.paddingLeft + plotWidth, this.mouse.y);
          ctx.stroke();

          // Calculate and draw price overlay on right Y-axis
          const hoverPrice = maxPrice - ((this.mouse.y - this.paddingTop) / plotHeight * (maxPrice - minPrice));
          ctx.fillStyle = 'hsl(195, 100%, 50%)';
          ctx.fillRect(width - this.paddingRight, this.mouse.y - 8, this.paddingRight, 16);
          ctx.fillStyle = '#06121e';
          ctx.font = 'bold 9px monospace';
          ctx.fillText(hoverPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), width - this.paddingRight + 4, this.mouse.y + 3);
        }

        // Draw Tooltip Stats in Top Left of Plot
        ctx.fillStyle = 'hsla(223, 20%, 6%, 0.85)';
        ctx.fillRect(this.paddingLeft + 10, this.paddingTop + 10, 220, 50);
        ctx.strokeStyle = 'hsla(195, 100%, 50%, 0.3)';
        ctx.strokeRect(this.paddingLeft + 10, this.paddingTop + 10, 220, 50);

        ctx.font = '10px monospace';
        ctx.fillStyle = 'hsl(215, 20%, 65%)';
        
        ctx.fillText(`O:`, this.paddingLeft + 18, this.paddingTop + 24);
        ctx.fillStyle = 'white';
        ctx.fillText(`${candle.open.toFixed(2)}`, this.paddingLeft + 32, this.paddingTop + 24);

        ctx.fillStyle = 'hsl(215, 20%, 65%)';
        ctx.fillText(`H:`, this.paddingLeft + 90, this.paddingTop + 24);
        ctx.fillStyle = 'hsl(145, 95%, 45%)';
        ctx.fillText(`${candle.high.toFixed(2)}`, this.paddingLeft + 104, this.paddingTop + 24);

        ctx.fillStyle = 'hsl(215, 20%, 65%)';
        ctx.fillText(`L:`, this.paddingLeft + 162, this.paddingTop + 24);
        ctx.fillStyle = 'hsl(342, 95%, 55%)';
        ctx.fillText(`${candle.low.toFixed(2)}`, this.paddingLeft + 176, this.paddingTop + 24);

        ctx.fillStyle = 'hsl(215, 20%, 65%)';
        ctx.fillText(`C:`, this.paddingLeft + 18, this.paddingTop + 38);
        ctx.fillStyle = 'white';
        ctx.fillText(`${candle.close.toFixed(2)}`, this.paddingLeft + 32, this.paddingTop + 38);

        ctx.fillStyle = 'hsl(195, 100%, 50%)';
        ctx.fillText(`SMA9: ${candle.sma9 ? candle.sma9.toFixed(2) : '-'}`, this.paddingLeft + 18, this.paddingTop + 52);

        ctx.fillStyle = 'hsl(270, 95%, 65%)';
        ctx.fillText(`SMA21: ${candle.sma21 ? candle.sma21.toFixed(2) : '-'}`, this.paddingLeft + 90, this.paddingTop + 52);

        ctx.fillStyle = 'hsl(40, 95%, 55%)';
        ctx.fillText(`RSI: ${candle.rsi ? candle.rsi.toFixed(1) : '-'}`, this.paddingLeft + 162, this.paddingTop + 52);
      }
    }
  }
}
