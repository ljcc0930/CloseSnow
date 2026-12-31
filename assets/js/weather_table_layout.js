// Responsive table measurements and observer lifecycle are isolated from page controls.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CloseSnowWeatherTableLayout = api;
}(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  const createController = ({ state, window, document, contentRoot, stickySingleTableLayout = {} }) => {
    const COMPACT_BREAKPOINT_PX = 554;
    const scope = contentRoot || document;
    const measureTextWidth = (text, font) => {
      const cache = measureTextWidth.cache || (measureTextWidth.cache = new Map());
      const cacheKey = `${font}\u0000${text || ""}`;
      if (cache.has(cacheKey)) return cache.get(cacheKey);
      const canvas = measureTextWidth.canvas || (measureTextWidth.canvas = document.createElement("canvas"));
      const context = canvas.getContext("2d");
      context.font = font;
      const width = context.measureText(text || "").width;
      cache.set(cacheKey, width);
      if (cache.size > 4000) cache.clear();
      return width;
    };

    const getLayoutModeForWidth = (width = window.innerWidth) => (width < COMPACT_BREAKPOINT_PX ? "compact" : "desktop");

    const updateLayoutMode = () => {
      const layoutMode = getLayoutModeForWidth();
      state.layoutMode = layoutMode;
      document.body.classList.toggle("mobile-simple", layoutMode === "compact");
      return layoutMode;
    };

    const _autoSizeQueryOnly = ({
      tableSelector,
      wrapSelector,
      queryVarName,
      minWidth = 150,
      maxWidth = 240,
      padding = 28,
    }) => {
      const table = scope.querySelector(tableSelector);
      const wrap = scope.querySelector(wrapSelector);
      if (!table || !wrap) return;
      const rows = Array.from(table.querySelectorAll("tbody tr"));
      const header = table.querySelector("thead .query-col") || table.querySelector("thead th");
      const sampleCell = table.querySelector("tbody td") || header;
      if (!sampleCell || !header) return;
      const font = window.getComputedStyle(sampleCell).font;
      const queryIndex = header && header.cellIndex >= 0 ? header.cellIndex : 0;
      const values = rows.map((row) => row.children[queryIndex]?.textContent?.trim() || "");
      const headerText = header.textContent?.trim() || "query";
      const queryMax = Math.max(
        measureTextWidth(headerText, font),
        ...values.map((value) => measureTextWidth(value, font)),
      );
      wrap.style.setProperty(
        queryVarName,
        `${Math.max(minWidth, Math.min(maxWidth, Math.ceil(queryMax + padding)))}px`,
      );
    };

    const _stretchSunColumns = () => {
      const wrap = scope.querySelector(".sun-single-wrap");
      const table = wrap?.querySelector(".sun-single-table");
      if (!table) return;
      const cols = table.querySelectorAll("col.col-sun");
      if (!cols.length) return;
      const width = Math.max(wrap.clientWidth, 58 * cols.length);
      const base = Math.floor(width / cols.length);
      const remainder = width % cols.length;
      cols.forEach((col, index) => { col.style.width = `${base + (index < remainder ? 1 : 0)}px`; });
      table.style.width = `${width}px`;
    };

    const sizeForecastTables = () => {
      _autoSizeQueryOnly({
        tableSelector: ".compact-grid-mobile-table",
        wrapSelector: ".compact-grid-mobile-wrap",
        queryVarName: "--compact-mobile-query-w",
      });
      _autoSizeQueryOnly({
        tableSelector: ".temperature-sticky-wrap .temperature-single-table",
        wrapSelector: ".temperature-sticky-wrap",
        queryVarName: "--temp-query-w",
        minWidth: 150,
        maxWidth: 220,
      });
      _autoSizeQueryOnly({
        tableSelector: ".weather-table-wrap .weather-table",
        wrapSelector: ".weather-table-wrap",
        queryVarName: "--weather-query-w",
        minWidth: 150,
        maxWidth: 220,
      });
      _autoSizeQueryOnly({
        tableSelector: ".snowfall-sticky-wrap.desktop-only .snowfall-sticky-table",
        wrapSelector: ".snowfall-sticky-wrap.desktop-only",
        queryVarName: "--snowfall-query-w",
      });
      _autoSizeQueryOnly({
        tableSelector: ".rain-sticky-wrap.desktop-only .rain-sticky-table",
        wrapSelector: ".rain-sticky-wrap.desktop-only",
        queryVarName: "--rain-query-w",
      });
      _autoSizeQueryOnly({
        tableSelector: ".sun-single-wrap .sun-single-table",
        wrapSelector: ".sun-single-wrap",
        queryVarName: "--sun-query-w",
      });
      _stretchSunColumns();
    };

    let layoutFrame = 0;
    let layoutObserver = null;

    const applyLayout = () => {
      if (layoutFrame) window.cancelAnimationFrame(layoutFrame);
      layoutFrame = window.requestAnimationFrame(() => {
        layoutFrame = 0;
        updateLayoutMode();
        if (state.layoutMode === "desktop") sizeForecastTables();
        if (typeof stickySingleTableLayout.applyFromDom === "function") {
          stickySingleTableLayout.applyFromDom({ root: scope });
        }
        const chart = scope.querySelector(".precip-chart-wrap");
        const todayCell = chart && !chart.dataset.positioned && chart.querySelector('[aria-current="date"]');
        if (todayCell) {
          const today = todayCell.getBoundingClientRect();
          const bounds = chart.getBoundingClientRect();
          if (isCompactLayout() || today.right > bounds.right) {
            const leadingWidth = chart.querySelector(".query-col")?.offsetWidth || 0;
            chart.scrollLeft += today.left - bounds.left - leadingWidth - today.width;
          }
          chart.dataset.positioned = "true";
        }
        const wrap = scope.querySelector(".mobile-forecast-wrap");
        const anchor = wrap && !wrap.dataset.positioned && wrap.querySelector("[data-table-anchor]");
        if (anchor) {
          const label = wrap.querySelector("thead .mobile-metric-label");
          const left = wrap.getBoundingClientRect().left + wrap.clientLeft + (label?.getBoundingClientRect().width || 0);
          wrap.scrollLeft += anchor.getBoundingClientRect().left - left;
          wrap.dataset.positioned = "true";
        }
      });
    };

    const observeLayoutContainers = () => {
      if (!window.ResizeObserver) return;
      if (layoutObserver) layoutObserver.disconnect();
      layoutObserver = new window.ResizeObserver(() => applyLayout());
      scope.querySelectorAll("[data-sticky-single-table-section]").forEach(element => layoutObserver.observe(element));
    };

    return { getLayoutModeForWidth, updateLayoutMode, applyLayout, observeLayoutContainers };
  };
  return { createController };
}));
