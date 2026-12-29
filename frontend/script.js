
'use strict';

const DEFAULTS = { url: 'https://stockcast-ai.onrender.com', interval: 0 };

const TITLES = {
  overview: 'Overview',
  analysis: 'Market Analysis',
  forecasting: 'Forecasting',
  model: 'Model Insights',
  watchlist: 'Watchlist',
  settings: 'Settings'
};

const COLORS = {
  actual: '#E6EAF0',
  forecast: '#4C8DFF',
  up: '#16A36A',
  down: '#E05252',
  grid: '#252C35',
  muted: '#89939F'
};

// Company names for supported stock tickers
const COMPANY_NAMES = {
  AMZN: 'Amazon',
  AAPL: 'Apple',
  GOOGL: 'Google (Alphabet)',
  NFLX: 'Netflix',
  KO: 'Coca-Cola',
  UBER: 'Uber',
  DIS: 'Disney',
  MSFT: 'Microsoft'
};

const COMPANY_ALIASES = {
  'COCA COLA': 'KO',
  'COCA-COLA': 'KO',
  'GOOGLE': 'GOOGL',
  'ALPHABET': 'GOOGL',
  'MICROSOFT': 'MSFT'
};

const companyName = (ticker) => COMPANY_NAMES[ticker] || ticker;

function resolveTicker(input) {
  const query = String(input ?? '').trim().toUpperCase();

  if (!query) return null;

  if (state.tickers.includes(query)) return query;

  if (
    COMPANY_ALIASES[query] &&
    state.tickers.includes(COMPANY_ALIASES[query])
  ) {
    return COMPANY_ALIASES[query];
  }

  const match = Object.entries(COMPANY_NAMES).find(([ticker, name]) =>
    state.tickers.includes(ticker) &&
    name.toUpperCase() === query
  );

  return match ? match[0] : null;
}

const $ = (id) => document.getElementById(id);

const pct = (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

const tone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

const MARKETS = {
  '': {
    currency: 'USD',
    label: 'US',
    zone: 'America/New_York',
    open: 570,
    close: 960
  },
  NS: {
    currency: 'INR',
    label: 'NSE',
    zone: 'Asia/Kolkata',
    open: 555,
    close: 930
  },
  BO: {
    currency: 'INR',
    label: 'BSE',
    zone: 'Asia/Kolkata',
    open: 555,
    close: 930
  }
};

const marketFor = (ticker) =>
  MARKETS[ticker.includes('.') ? ticker.split('.').pop() : ''];

// Currency formatting
function money(value, currency = state.data?.currency, signed = false) {
  const options = currency
    ? { style: 'currency', currency }
    : {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    };

  if (signed) options.signDisplay = 'exceptZero';

  return new Intl.NumberFormat(
    currency === 'INR' ? 'en-IN' : 'en-US',
    options
  ).format(value);
}

// Local storage
const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },

  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage unavailable
    }
  }
};

const state = {
  tickers: [],
  ticker: store.get('sc.ticker', null),
  data: null,
  cache: new Map(),
  request: null,
  days: 0,
  sort: { key: 'day', dir: 1 },
  timer: null,

  settings: {
    ...DEFAULTS,
    ...store.get('sc.settings', {})
  },

  watch: store.get('sc.watch', [])
};

const cleanUrl = (url) =>
  url.trim().replace(/\/+$/, '').replace(/\/forecast$/, '');

state.settings.url = cleanUrl(state.settings.url);

/* ---------- DATA ---------- */

async function getJson(path, signal) {
  const res = await fetch(state.settings.url + path, {
    cache: 'no-store',
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(30000)
    ])
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);

    const detail =
      typeof body?.detail === 'string'
        ? ` ${body.detail}`
        : '';

    throw new Error(
      `The API returned HTTP ${res.status}.${detail}`
    );
  }

  return res.json();
}

function parse(json, requested) {
  const close = Number(json.last_close);

  if (
    json.error ||
    !json.ticker ||
    !(close > 0) ||
    !Array.isArray(json.forecast) ||
    !json.forecast.length
  ) {
    throw new Error(
      typeof json.error === 'string'
        ? json.error
        : 'The API response is missing expected fields.'
    );
  }

  const ticker = String(json.ticker).toUpperCase();

  if (ticker !== requested) {
    throw new Error(
      `Asked for ${requested} but the API returned ${ticker}.`
    );
  }

  const rows = json.forecast.map((r) => {
    const day = Number(r.Forecast_Day);
    const price = Number(r.Predicted_Close);

    if (
      !Number.isFinite(day) ||
      !Number.isFinite(price)
    ) {
      throw new Error('A forecast record is not numeric.');
    }

    return {
      day,
      price,
      diff: price - close,
      change: (price / close - 1) * 100
    };
  }).sort((a, b) => a.day - b.day);

  const history = (
    Array.isArray(json.history) ? json.history : []
  )
    .map((h) => ({
      date: String(h.date).slice(0, 10),
      close: Number(h.close)
    }))
    .filter((h) => h.close > 0);

  return {
    ticker,
    date: String(json.last_date).slice(0, 10),
    close,
    rows,
    history,
    name: json.company_name || companyName(ticker),
    metrics: json.metrics || null,
    currency: json.currency || marketFor(ticker)?.currency
  };
}

// Load supported tickers and forecast
async function load({ refreshList = false } = {}) {
  state.request?.abort();

  const request = state.request = new AbortController();

  document.body.classList.add('busy');
  $('refresh').disabled = true;
  $('state').textContent = 'Loading';

  try {
    if (refreshList || !state.tickers.length) {
      const root = await getJson('/', request.signal);

      if (!Array.isArray(root.supported_tickers)) {
        throw new Error(
          'The API did not return supported_tickers.'
        );
      }

      if (request !== state.request) return;

      state.tickers = root.supported_tickers.map(
        (t) => String(t).toUpperCase()
      );

      // Show company names with ticker symbols in dropdown
      $('tickers').replaceChildren(
        ...state.tickers.map(
          (ticker) =>
            new Option(
              `${companyName(ticker)} (${ticker})`,
              ticker
            )
        )
      );
    }

    if (!state.tickers.length) {
      throw new Error('The backend has no registered models.');
    }

    if (!state.tickers.includes(state.ticker)) {
      select(state.tickers[0]);
    }

    const ticker = state.ticker;

    const data = parse(
      await getJson(
        `/forecast?ticker=${encodeURIComponent(ticker)}`,
        request.signal
      ),
      ticker
    );

    if (request !== state.request) return;

    state.data = data;
    state.cache.set(ticker, data);

    $('updated').textContent = new Date().toLocaleTimeString(
      [],
      {
        hour: '2-digit',
        minute: '2-digit'
      }
    );

    $('banner').hidden = true;
    $('state').textContent = 'Ready';

    render();

  } catch (err) {
    if (request !== state.request) return;

    const reason =
      err.name === 'TimeoutError'
        ? 'The request timed out.'
        : err instanceof TypeError
          ? `Cannot reach ${state.settings.url}. Check that FastAPI is running.`
          : err.message;

    showBanner(
      state.data
        ? `${reason} Showing the last loaded forecast.`
        : reason
    );

    $('state').textContent = state.data
      ? 'Stale'
      : 'Unavailable';

    if (!state.data) {
      emptyRows('No forecast loaded.');
    }

    renderWatchlist();

  } finally {
    if (request === state.request) {
      document.body.classList.remove('busy');
      $('refresh').disabled = false;
    }
  }
}

// Select stock
function select(ticker) {
  state.ticker = ticker;

  store.set('sc.ticker', ticker);

  state.data = state.cache.get(ticker) ?? null;

  if (state.data) {
    render();
  } else {
    clearView();
  }

  marketStatus();
}

// Search by company name or ticker symbol
function choose(input) {
  const query = String(input ?? '').trim();

  if (!query) return false;

  const ticker = resolveTicker(query);

  if (!ticker) {
    const available = state.tickers
      .map((t) => `${companyName(t)} (${t})`)
      .join(', ');

    showBanner(
      state.tickers.length
        ? `${query} is not supported. Available: ${available}.`
        : 'The ticker list has not loaded. Press Refresh.'
    );

    return false;
  }

  $('banner').hidden = true;

  if (ticker !== state.ticker || !state.data) {
    select(ticker);
    load();
  }

  return true;
}

function showBanner(text) {
  $('banner').textContent = text;
  $('banner').hidden = false;
}

/* ---------- RENDERING ---------- */

function setSigned(id, value, text) {
  const el = $(id);

  el.textContent = text;

  el.classList.remove('up', 'down');

  if (tone(value)) {
    el.classList.add(tone(value));
  }
}

function emptyRows(text) {
  $('rows').innerHTML =
    '<tr><td colspan="4"></td></tr>';

  $('rows').querySelector('td').textContent = text;
}

function clearView() {
  $('symbol').textContent =
    $('model-ticker').textContent = state.ticker ?? '—';

  $('company').textContent = '';

  [
    'last-close',
    'last-date',
    'end-price',
    'end-change',
    'direction',
    'max',
    'min',
    'avg',
    'up-days'
  ].forEach((id) => setSigned(id, 0, '—'));

  $('metrics').textContent = '';
  $('export').disabled = true;

  emptyRows('Loading…');

  if (window.Plotly) {
    ['price-chart', 'change-chart'].forEach(
      (id) => Plotly.purge(id)
    );
  }

  renderWatchlist();
}

function render() {
  const {
    ticker,
    name,
    date,
    close,
    rows,
    metrics
  } = state.data;

  const last = rows[rows.length - 1];

  const prices = rows.map((r) => r.price);

  $('symbol').textContent =
    $('model-ticker').textContent = ticker;

  $('company').textContent = name || companyName(ticker);

  document.querySelectorAll('.horizon').forEach((el) => {
    el.textContent = rows.length;
  });

  $('last-close').textContent = money(close);
  $('last-date').textContent = date;
  $('end-price').textContent = money(last.price);

  setSigned(
    'end-change',
    last.change,
    pct(last.change)
  );

  setSigned(
    'direction',
    last.change,
    last.change > 0
      ? '▲ Up'
      : last.change < 0
        ? '▼ Down'
        : 'Flat'
  );

  $('max').textContent = money(Math.max(...prices));
  $('min').textContent = money(Math.min(...prices));

  $('avg').textContent = money(
    prices.reduce((a, b) => a + b, 0) / prices.length
  );

  $('up-days').textContent =
    `${rows.filter((r, i) =>
      r.price > (i ? rows[i - 1].price : close)
    ).length} of ${rows.length}`;

  $('chart-note').textContent = state.data.history.length
    ? 'Day 0 is the latest actual close. Earlier points are actual history.'
    : 'Day 0 is the latest actual close. The API sent no price history, so none is plotted.';

  const entries = Object.entries(metrics ?? {});

  $('metrics').replaceChildren(
    ...(entries.length
      ? entries
      : [['Status', 'Not supplied by the API']]
    ).map(([key, value]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');

      dt.textContent = key;
      dd.textContent = value;

      row.append(dt, dd);

      return row;
    })
  );

  $('export').disabled = false;

  renderTable();
  renderWatchlist();
  drawCharts();
}

function renderTable() {
  if (!state.data) return;

  const { key, dir } = state.sort;

  const rows = [...state.data.rows].sort(
    (a, b) => (a[key] - b[key]) * dir
  );

  $('rows').innerHTML = rows.map((r) =>
    `<tr><td>Day ${r.day}</td><td>${money(r.price)}</td>` +
    `<td class="${tone(r.diff)}">${money(r.diff, state.data.currency, true)}</td>` +
    `<td class="${tone(r.change)}">${pct(r.change)}</td></tr>`
  ).join('');
}

function layout(extra) {
  const axis = {
    gridcolor: COLORS.grid,
    linecolor: COLORS.grid,
    zeroline: false
  };

  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',

    font: {
      family: 'IBM Plex Sans, system-ui, sans-serif',
      size: 11,
      color: COLORS.muted
    },

    margin: {
      l: 56,
      r: 12,
      t: 8,
      b: 36
    },

    hoverlabel: {
      bgcolor: '#191F26',
      bordercolor: COLORS.grid,
      font: { color: '#E6EAF0' }
    },

    ...extra,

    xaxis: {
      ...axis,
      ...extra.xaxis
    },

    yaxis: {
      ...axis,
      ...extra.yaxis
    }
  };
}

function drawCharts() {
  if (!state.data) return;

  if (!window.Plotly) {
    showBanner(
      'Plotly did not load, so charts are unavailable. Check your internet connection.'
    );
    return;
  }

  const {
    close,
    rows,
    date,
    history,
    currency
  } = state.data;

  const config = {
    responsive: true,
    displaylogo: false,
    scrollZoom: true,
    modeBarButtonsToRemove: ['lasso2d', 'select2d']
  };

  if ($('price-chart').offsetParent) {
    const past = history.filter((h) => h.date < date);

    const actual = [...past, { date, close }];

    const shown = state.days
      ? rows.slice(0, state.days)
      : rows;

    const end = shown[shown.length - 1].day;

    const start = state.days
      ? -Math.min(past.length, state.days)
      : -past.length;

    const values = [
      ...actual.slice(start - 1).map((h) => h.close),
      ...shown.map((r) => r.price)
    ];

    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = (hi - lo) * 0.12 || hi * 0.01;

    Plotly.react(
      'price-chart',
      [
        {
          x: actual.map((h, i) => i - past.length),
          y: actual.map((h) => h.close),
          name: 'Actual close',
          mode: past.length ? 'lines' : 'markers',

          line: {
            color: COLORS.actual,
            width: 1.5
          },

          marker: {
            color: COLORS.actual,
            size: 8
          },

          customdata: actual.map(
            (h) => [h.date, money(h.close)]
          ),

          hovertemplate:
            '%{customdata[0]}<br>%{customdata[1]}<extra>Actual</extra>'
        },

        {
          x: [0, ...rows.map((r) => r.day)],
          y: [close, ...rows.map((r) => r.price)],
          name: 'LSTM forecast',
          mode: 'lines',

          line: {
            color: COLORS.forecast,
            width: 2,
            dash: 'dot'
          },

          customdata: [
            money(close),
            ...rows.map((r) => money(r.price))
          ],

          hovertemplate:
            'Day %{x}<br>%{customdata}<extra>Forecast</extra>'
        }
      ],

      layout({
        hovermode: 'closest',
        dragmode: 'pan',
        showlegend: true,

        uirevision: `${state.data.ticker}-${state.days}`,

        legend: {
          orientation: 'h',
          x: 0,
          y: 1.08
        },

        margin: {
          l: 72,
          r: 12,
          t: 32,
          b: 40
        },

        xaxis: {
          title: {
            text: `Trading days from ${date}`
          },
          range: [start - 0.5, end + 0.5]
        },

        yaxis: {
          title: { text: currency ?? '' },
          tickformat: ',.2f',
          range: [lo - pad, hi + pad]
        },

        shapes: [
          {
            type: 'rect',
            xref: 'x',
            yref: 'paper',
            x0: 0,
            x1: rows[rows.length - 1].day,
            y0: 0,
            y1: 1,
            fillcolor: 'rgba(76,141,255,0.05)',
            line: { width: 0 },
            layer: 'below'
          },

          {
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: 0,
            x1: 0,
            y0: 0,
            y1: 1,
            line: {
              color: COLORS.muted,
              width: 1
            }
          }
        ]
      }),

      config
    );
  }

  if ($('change-chart').offsetParent) {
    const daily = rows.map((r, i) =>
      (r.price / (i ? rows[i - 1].price : close) - 1) * 100
    );

    Plotly.react(
      'change-chart',
      [
        {
          type: 'bar',
          x: rows.map((r) => r.day),
          y: daily,

          marker: {
            color: daily.map(
              (v) => v < 0 ? COLORS.down : COLORS.up
            )
          },

          hovertemplate:
            'Day %{x}<br>%{y:.2f}%<extra></extra>'
        }
      ],

      layout({
        xaxis: {},
        yaxis: {
          ticksuffix: '%',
          zeroline: true,
          zerolinecolor: COLORS.muted
        }
      }),

      config
    );
  }
}

// Watchlist
function renderWatchlist() {
  const list = $('watchlist');

  list.textContent = '';

  if (!state.watch.length) {
    list.innerHTML =
      '<li>No tickers saved. Add one above.</li>';
  }

  state.watch.forEach((ticker) => {
    const li = document.createElement('li');
    const pick = document.createElement('button');
    const price = document.createElement('span');
    const remove = document.createElement('button');

    const loaded = state.cache.get(ticker);
    const supported = state.tickers.includes(ticker);

    li.className =
      ticker === state.ticker ? 'current' : '';

    pick.type = remove.type = 'button';
    pick.className = 'pick';

    pick.textContent =
      `${companyName(ticker)} (${ticker})`;

    pick.disabled = !supported;

    pick.onclick = () => {
      if (choose(ticker)) {
        location.hash = 'overview';
      }
    };

    price.textContent =
      !supported && state.tickers.length
        ? 'Not supported'
        : loaded
          ? money(loaded.close, loaded.currency)
          : 'Not loaded';

    remove.className = 'btn';
    remove.textContent = 'Remove';

    remove.onclick = () => {
      state.watch = state.watch.filter(
        (t) => t !== ticker
      );

      store.set('sc.watch', state.watch);

      renderWatchlist();
    };

    li.append(pick, price, remove);

    list.append(li);
  });
}

/* ---------- NAVIGATION AND CONTROLS ---------- */

function route() {
  const view = TITLES[location.hash.slice(1)]
    ? location.hash.slice(1)
    : 'overview';

  const main = document.querySelector('main');

  main.dataset.view = view;

  document.querySelectorAll('.panel').forEach((p) => {
    p.hidden = !p.dataset.views.split(' ').includes(view);
  });

  document.querySelectorAll('#nav a').forEach((a) => {
    const on = a.hash === `#${view}`;

    a.classList.toggle('on', on);

    if (on) {
      a.setAttribute('aria-current', 'page');
    } else {
      a.removeAttribute('aria-current');
    }
  });

  $('title').textContent = TITLES[view];

  $('app').classList.remove('open');

  drawCharts();
}

function exportCsv() {
  const { ticker, date, rows } = state.data;

  const lines = [
    'Forecast_Day,Predicted_Close,Change,Change_Percent',

    ...rows.map(
      (r) =>
        `${r.day},${r.price},${r.diff.toFixed(4)},${r.change.toFixed(4)}`
    )
  ];

  const link = document.createElement('a');

  link.href = URL.createObjectURL(
    new Blob([lines.join('\n')], {
      type: 'text/csv'
    })
  );

  link.download = `${ticker}_forecast_${date}.csv`;

  link.click();

  setTimeout(
    () => URL.revokeObjectURL(link.href),
    1000
  );
}

function marketStatus() {
  const market = state.ticker && marketFor(state.ticker);

  if (!market) {
    $('market').textContent = '';
    return;
  }

  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: market.zone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );

  const mins =
    Number(parts.hour) * 60 + Number(parts.minute);

  const open =
    !['Sat', 'Sun'].includes(parts.weekday) &&
    mins >= market.open &&
    mins < market.close;

  $('market').textContent =
    `${open ? 'In' : 'Outside'} ${market.label} session hours`;
}

function schedule() {
  clearInterval(state.timer);

  if (state.settings.interval) {
    state.timer = setInterval(
      () => load({ refreshList: true }),
      state.settings.interval * 1000
    );
  }
}

/* ---------- EVENT LISTENERS ---------- */

document.addEventListener('DOMContentLoaded', () => {

  $('refresh').onclick = () =>
    load({ refreshList: true });

  $('export').onclick = exportCsv;

  $('menu').onclick = () =>
    $('app').classList.add('open');

  $('scrim').onclick = () =>
    $('app').classList.remove('open');

  $('collapse').onclick = () => {
    store.set(
      'sc.collapsed',
      $('app').classList.toggle('collapsed')
    );

    setTimeout(
      () => window.dispatchEvent(new Event('resize')),
      50
    );
  };

  $('app').classList.toggle(
    'collapsed',
    store.get('sc.collapsed', false)
  );

  $('ranges').onclick = (e) => {
    const button = e.target.closest('button');

    if (!button) return;

    state.days = Number(button.dataset.days);

    $('ranges')
      .querySelectorAll('button')
      .forEach((b) =>
        b.classList.toggle('on', b === button)
      );

    drawCharts();
  };

  document.querySelector('thead').onclick = (e) => {
    const button = e.target.closest('button');

    if (!button) return;

    const key = button.dataset.sort;

    state.sort = {
      key,
      dir: state.sort.key === key
        ? -state.sort.dir
        : 1
    };

    document.querySelectorAll('th').forEach(
      (th) => th.removeAttribute('aria-sort')
    );

    button.parentElement.setAttribute(
      'aria-sort',
      state.sort.dir > 0
        ? 'ascending'
        : 'descending'
    );

    renderTable();
  };

  const search = () => {
    if (choose($('ticker-input').value)) {
      $('ticker-input').value = '';
    }
  };

  $('search').onsubmit = (e) => {
    e.preventDefault();
    search();
  };

  $('ticker-input').onchange = search;

  // Watchlist form: accepts company names and ticker symbols
  $('watch-form').onsubmit = (e) => {
    e.preventDefault();

    const query = $('watch-input').value.trim();

    const ticker = resolveTicker(query);

    if (!ticker) {
      showBanner(
        `${query} is not in the backend's supported list.`
      );
      return;
    }

    $('banner').hidden = true;

    if (!state.watch.includes(ticker)) {
      state.watch.push(ticker);
    }

    store.set('sc.watch', state.watch);

    e.target.reset();

    renderWatchlist();
  };

  $('api-url').value = state.settings.url;
  $('interval').value = state.settings.interval;

  $('settings').onsubmit = (e) => {
    e.preventDefault();

    const url = cleanUrl($('api-url').value);

    const moved = url !== state.settings.url;

    state.settings = {
      url,
      interval: Number($('interval').value)
    };

    $('api-url').value = url;

    store.set('sc.settings', state.settings);

    $('saved').textContent = 'Saved';

    setTimeout(() => {
      $('saved').textContent = '';
    }, 2000);

    if (moved) {
      state.tickers = [];
      state.cache.clear();
      state.data = null;

      $('tickers').replaceChildren();

      clearView();
    }

    schedule();

    load({ refreshList: true });
  };

  window.addEventListener('hashchange', route);

  marketStatus();

  setInterval(marketStatus, 30000);

  renderWatchlist();

  route();

  schedule();

  load({ refreshList: true });
});
