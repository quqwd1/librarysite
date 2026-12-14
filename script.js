
'use strict';

/* ==================== КОНФІГУРАЦІЯ ====================
   Змінюйте тут адреси публічних CSV та ідентифікатори полів Google Форм.
   Readers і Bookings НЕ завантажуються на сайт.
*/

const CONFIG = Object.freeze({
  csv: {
    books: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQmtZrHyFsXsskRERvp2sD2cQCguk_v5fNXRtKifg7uG-Zap2TJdSaHoKX7gZaBqVVHW-EUFQEBl0HA/pub?gid=795698362&single=true&output=csv',
    events: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQmtZrHyFsXsskRERvp2sD2cQCguk_v5fNXRtKifg7uG-Zap2TJdSaHoKX7gZaBqVVHW-EUFQEBl0HA/pub?gid=1062310010&single=true&output=csv'
  },
  forms: {
    readers: {
      url: 'https://docs.google.com/forms/d/e/1FAIpQLScrs7YjkH1v_b1ErxU0GBgRU2RO44fLOe1xZ7Ug9pWij5j7yg/viewform',
      entries: {
        number: 'entry.1960536358',
        name: 'entry.1440234930',
        className: 'entry.85204917',
        email: 'entry.1390334327'
      }
    },
    bookings: {
      url: 'https://docs.google.com/forms/d/e/1FAIpQLSeeqdZNcSGH8wfOAO4CgwPb8D6LaGGQ8BVcx5g50c6ehsJ4gA/viewform',
      entries: {
        id: 'entry.1883033654',
        title: 'entry.167897604',
        name: 'entry.597755991',
        number: 'entry.567033906'
      }
    }
  },
  columns: {
    books: [
      'ID',
      'Назва',
      'Автор',
      'Жанр',
      'Рік',
      'Опис',
      'URL_обкладинки',
      'Статус',
      'Новинка'
    ],
    events: [
      'ID',
      'Назва_події',
      'Дата',
      'Час',
      'Місце',
      'Опис',
      'URL_банера'
    ]
  },
  timeoutMs: 20000
});

/* ==================== ДОПОМІЖНІ ФУНКЦІЇ ==================== */

const $ = (id) => document.getElementById(id);

const clean = (value) => String(value ?? '').trim();

const fold = (value) =>
  clean(value).normalize('NFC').toLocaleLowerCase('uk-UA');

const state = {
  books: [],
  events: [],
  booksPhase: 'idle',
  eventsPhase: 'idle',
  ticket: null,
  selectedBook: null
};

// Безпечне створення HTML-елементів.

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);

  if (className) node.className = className;
  if (text !== '') node.textContent = text;

  return node;
}

function setText(id, text) {
  $(id).textContent = text;
}

function show(id, visible) {
  $(id).hidden = !visible;
}

/* ==================== ЗОБРАЖЕННЯ ==================== */

const svgData = (svg) =>
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

const placeholders = {
  book: svgData(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 210"><rect x="9" y="5" width="142" height="200" rx="7" fill="#587968"/><path d="M20 15h120v180H20z" fill="none" stroke="#b8c9ba" stroke-width="2"/><path d="M41 95h78m-65 12h52" stroke="#e4ebe3" stroke-width="2"/><path d="M26 15v180" stroke="#173f35" opacity=".25"/></svg>'
  ),
  event: svgData(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 350"><rect width="800" height="350" fill="#e4ebe3"/><circle cx="400" cy="175" r="116" fill="#d5e1d4"/><path d="M287 103q65-24 113 15 48-39 113-15v150q-65-24-113 15-48-39-113-15z" fill="#f7f6f2" stroke="#587968" stroke-width="6" stroke-linejoin="round"/><path d="M400 119v149M310 144q36-8 65 10m-65 16q36-8 65 10m50-26q29-18 65-10m-65 36q29-18 65-10" fill="none" stroke="#8ba291" stroke-width="4" stroke-linecap="round"/></svg>'
  )
};

function safeImageUrl(value) {
  try {
    const url = new URL(clean(value));

    return ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
}

function makeImage(url, kind, className, alt) {
  const img = el('img', className);

  img.alt = alt;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';

  img.addEventListener(
    'error',
    () => {
      img.src = placeholders[kind];
    },
    { once: true }
  );

  img.src = safeImageUrl(url) || placeholders[kind];

  return img;
}

/* ==================== ПОВІДОМЛЕННЯ ==================== */

function feedback(id, type, message, retry, source) {
  const node = $(id);

  node.replaceChildren();
  node.classList.toggle('error', type === 'error');
  node.hidden = !message;

  if (!message) return;

  if (type === 'loading') {
    const spinner = el('span', 'spinner');

    spinner.setAttribute('aria-hidden', 'true');
    node.append(spinner);
  }

  node.append(el('span', '', message));

  if (retry) {
    const button = el(
      'button',
      'button button-outline',
      'Спробувати ще раз'
    );

    button.type = 'button';
    button.addEventListener('click', retry);

    node.append(button);
  }

  if (source) {
    const link = el('a', '', 'Перевірити CSV ↗');

    link.href = source;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';

    node.append(link);
  }
}

/* ==================== ЗАВАНТАЖЕННЯ CSV ==================== */

// Уніфікація заголовків.
// URL_банера та URL банера тепер вважаються однаковими.
// Також враховуються регістр і невидимі символи.

function headerKey(value) {
  return fold(value)
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/[\s_]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

function canonicalHeader(header, kind) {
  const key = headerKey(header);

  return (
    CONFIG.columns[kind].find(
      (name) => headerKey(name) === key
    ) || clean(header)
  );
}

async function loadCSV(kind) {
  if (!window.Papa) {
    throw new Error(
      'Не вдалося завантажити бібліотеку Papa Parse. Перевірте з’єднання та перезавантажте сторінку.'
    );
  }

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    CONFIG.timeoutMs
  );

  try {
    const response = await fetch(CONFIG.csv[kind], {
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
      referrerPolicy: 'no-referrer'
    });

    if (!response.ok) {
      throw new Error(
        `Сервер повернув HTTP ${response.status}. Перевірте доступ до опублікованої таблиці.`
      );
    }

    const csv = (await response.text()).replace(/^\uFEFF/, '');

    if (/^\s*(?:<!doctype\s+html|<html\b)/i.test(csv)) {
      throw new Error(
        'Замість CSV отримано HTML. Перевірте публікацію таблиці.'
      );
    }

    const parsed = window.Papa.parse(csv, {
      header: true,
      delimiter: ',',
      skipEmptyLines: 'greedy',
      dynamicTyping: false,

      transformHeader: (header) =>
        canonicalHeader(header, kind),

      transform: (value) => clean(value)
    });

    const missing = CONFIG.columns[kind].filter(
      (key) => !parsed.meta.fields?.includes(key)
    );

    if (missing.length) {
      throw new Error(
        `У CSV відсутні стовпці: ${missing.join(', ')}. ` +
        `Отримані заголовки: ${
          (parsed.meta.fields || []).join(' | ') || '(немає)'
        }.`
      );
    }

    // Не блокуємо каталог через порожні кінцеві клітинки.

    const errors = parsed.errors.filter(
      (item) => item.code !== 'TooFewFields'
    );

    if (errors.length) {
      const first = errors[0];

      throw new Error(
        `Помилка CSV: ${first.code || first.type} (` +
        `${
          Number.isInteger(first.row)
            ? 'рядок даних ' + (first.row + 1)
            : 'заголовок або формат'
        }). Перевірте структуру таблиці.`
      );
    }

    if (parsed.errors.length) {
      console.warn(
        `[Бібліотека: ${kind}] Деякі рядки мають порожні кінцеві клітинки.`,
        parsed.errors
      );
    }

    console.info(
      `[Бібліотека: ${kind}] CSV отримано. Заголовки:`,
      parsed.meta.fields,
      `Рядків: ${parsed.data.length}`
    );

    return parsed.data.filter((row) =>
      Object.values(row).some(
        (value) => clean(value) !== ''
      )
    );

  } catch (error) {
    console.error(
      `[Бібліотека: ${kind}] Помилка завантаження CSV:`,
      error
    );

    if (error.name === 'AbortError') {
      throw new Error(
        'Час очікування минув. Спробуйте ще раз.'
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        'Не вдалося отримати CSV. Можлива проблема мережі або обмеження CORS. Відкрийте F12 → Console, щоб побачити подробиці. Пряме відкриття CSV не гарантує доступ із JavaScript.'
      );
    }

    throw error;

  } finally {
    clearTimeout(timeout);
  }
}

/* ==================== ОБРОБКА ДАНИХ ==================== */

function normalizeBooks(rows) {
  return rows
    .filter((row) => row.ID && row.Назва)
    .map((row) => ({
      id: clean(row.ID),
      title: clean(row.Назва),
      author: clean(row.Автор),
      genre: clean(row.Жанр),
      year: clean(row.Рік),
      description: clean(row.Опис),
      cover: clean(row.URL_обкладинки),
      status: clean(row.Статус),
      isNew: fold(row.Новинка) === 'так'
    }));
}

function normalizeEvents(rows) {
  return rows
    .filter((row) => row.Назва_події)
    .map((row) => ({
      id: clean(row.ID),
      title: clean(row.Назва_події),
      date: clean(row.Дата),
      time: clean(row.Час),
      place: clean(row.Місце),
      description: clean(row.Опис),
      banner: clean(row.URL_банера)
    }));
}

/* ==================== ОНОВЛЕННЯ КАТАЛОГУ ==================== */

async function refreshBooks() {
  if (state.booksPhase === 'loading') return;

  state.booksPhase = 'loading';

  $('refresh-books').disabled = true;

  for (const id of ['book-grid', 'new-grid']) {
    $(id).replaceChildren();
    $(id).setAttribute('aria-busy', 'true');
  }

  if ($('booking-dialog').open) {
    $('booking-dialog').close();
  }

  setText('book-count', 'Завантаження каталогу…');

  feedback(
    'books-feedback',
    'loading',
    'Завантажуємо книги…'
  );

  feedback(
    'new-feedback',
    'loading',
    'Завантажуємо новинки…'
  );

  try {
    state.books = normalizeBooks(
      await loadCSV('books')
    );

    state.booksPhase = 'ready';

    populateFilters();
    renderBooks();
    renderNew();

  } catch (error) {
    state.books = [];
    state.booksPhase = 'error';

    setText('book-count', 'Каталог недоступний');

    feedback(
      'books-feedback',
      'error',
      error.message,
      refreshBooks,
      CONFIG.csv.books
    );

    feedback(
      'new-feedback',
      'error',
      'Новинки недоступні, поки каталог не завантажено.',
      refreshBooks,
      CONFIG.csv.books
    );

  } finally {
    $('refresh-books').disabled = false;

    for (const id of ['book-grid', 'new-grid']) {
      $(id).setAttribute('aria-busy', 'false');
    }
  }
}

/* ==================== ОНОВЛЕННЯ ПОДІЙ ==================== */

async function refreshEvents() {
  if (state.eventsPhase === 'loading') return;

  state.eventsPhase = 'loading';

  $('refresh-events').disabled = true;

  $('event-grid').replaceChildren();
  $('event-grid').setAttribute('aria-busy', 'true');

  feedback(
    'events-feedback',
    'loading',
    'Завантажуємо афішу…'
  );

  try {
    state.events = normalizeEvents(
      await loadCSV('events')
    );

    state.eventsPhase = 'ready';

    $('event-grid').replaceChildren(
      ...state.events.map(eventCard)
    );

    feedback(
      'events-feedback',
      'empty',
      state.events.length
        ? ''
        : 'Наразі немає опублікованих подій.'
    );

  } catch (error) {
    state.events = [];
    state.eventsPhase = 'error';

    feedback(
      'events-feedback',
      'error',
      error.message,
      refreshEvents,
      CONFIG.csv.events
    );

  } finally {
    $('refresh-events').disabled = false;

    $('event-grid').setAttribute(
      'aria-busy',
      'false'
    );
  }
}

/* ==================== ФІЛЬТРИ ==================== */

function populateFilters() {
  const genreSelect = $('genre');
  const oldGenre = genreSelect.value;

  const genres = new Map();

  state.books.forEach((book) => {
    if (
      book.genre &&
      !genres.has(fold(book.genre))
    ) {
      genres.set(
        fold(book.genre),
        book.genre
      );
    }
  });

  const options = [...genres].sort(
    (a, b) => a[1].localeCompare(b[1], 'uk')
  );

  genreSelect.replaceChildren(
    new Option('Усі жанри', ''),
    ...options.map(
      ([value, label]) => new Option(label, value)
    )
  );

  genreSelect.value = options.some(
    ([value]) => value === oldGenre
  )
    ? oldGenre
    : '';

  const statusSelect = $('status');
  const oldStatus = statusSelect.value;

  const statuses = new Map([
    ['вільна', 'Вільна'],
    ['заброньована', 'Заброньована']
  ]);

  state.books.forEach((book) => {
    if (!statuses.has(fold(book.status))) {
      statuses.set(
        fold(book.status),
        book.status || 'Не вказано'
      );
    }
  });

  statusSelect.replaceChildren(
    new Option('Усі статуси', ''),
    ...[...statuses].map(
      ([value, label]) =>
        new Option(label, value || '__empty__')
    )
  );

  statusSelect.value = [...statusSelect.options].some(
    (option) => option.value === oldStatus
  )
    ? oldStatus
    : '';
}

/* ==================== КАРТКА КНИГИ ==================== */

function bookCard(book) {
  const card = el('article', 'book-card');

  const cover = el('div', 'cover-wrap');

  cover.append(
    makeImage(
      book.cover,
      'book',
      '',
      `Обкладинка книги «${book.title}»`
    )
  );

  if (book.isNew) {
    cover.append(
      el('span', 'new-tag', 'Новинка')
    );
  }

  const heading = el('div');

  heading.append(
    el('h3', '', book.title),
    el(
      'p',
      'book-author',
      book.author || 'Автор не вказаний'
    )
  );

  const meta = el('div', 'book-meta');

  meta.append(
    el('span', '', book.genre || 'Жанр не вказано'),
    el('span', '', book.year || 'Рік не вказано')
  );

  const description = el(
    'p',
    'book-description',
    book.description || 'Опис відсутній.'
  );

  const status = fold(book.status);

  const isAvailable =
    status === 'вільна' &&
    /^\d+$/.test(book.id);

  const bottom = el('div', 'book-bottom');

  const indicator = el(
    'p',
    'book-status ' +
      (
        status === 'вільна'
          ? 'available'
          : status === 'заброньована'
            ? 'reserved'
            : 'unknown'
      )
  );

  const dot = el('span', 'status-dot');

  dot.setAttribute('aria-hidden', 'true');

  indicator.append(
    dot,
    el(
      'span',
      '',
      book.status || 'Статус не вказано'
    )
  );

  const button = el(
    'button',
    'button button-primary',
    isAvailable ? 'Забронювати' : 'Недоступна'
  );

  button.type = 'button';
  button.disabled = !isAvailable;

  if (isAvailable) {
    button.addEventListener(
      'click',
      () => openBooking(book)
    );
  }

  bottom.append(indicator, button);

  card.append(
    cover,
    heading,
    meta,
    description,
    bottom
  );

  return card;
}

/* ==================== ПОШУК КНИГ ==================== */

function renderBooks() {
  if (state.booksPhase !== 'ready') return;

  const query = fold($('search').value);
  const genre = $('genre').value;
  const status = $('status').value;

  const filtered = state.books.filter((book) => {
    const terms = query.split(/\s+/).filter(Boolean);

    const haystack = fold(
      `${book.title} ${book.author}`
    );

    return (
      terms.every((term) => haystack.includes(term)) &&
      (!genre || fold(book.genre) === genre) &&
      (
        !status ||
        (fold(book.status) || '__empty__') === status
      )
    );
  });

  $('book-grid').replaceChildren(
    ...filtered.map(bookCard)
  );

  setText(
    'book-count',
    `Знайдено книг: ${filtered.length} із ${state.books.length}`
  );

  feedback(
    'books-feedback',
    'empty',
    filtered.length
      ? ''
      : state.books.length
        ? 'За вашим запитом нічого не знайдено. Спробуйте змінити пошук або скинути фільтри.'
        : 'Каталог поки порожній.'
  );
}

function resetFilters() {
  $('search').value = '';
  $('genre').value = '';
  $('status').value = '';

  renderBooks();
}

/* ==================== НОВИНКИ ==================== */

function renderNew() {
  const books = state.books.filter(
    (book) => book.isNew
  );

  $('new-grid').replaceChildren(
    ...books.map(bookCard)
  );

  feedback(
    'new-feedback',
    'empty',
    books.length
      ? ''
      : 'Наразі немає позначених новинок.'
  );
}

/* ==================== КАРТКИ ПОДІЙ ==================== */

function eventCard(event) {
  const card = el('article', 'event-card');
  const body = el('div', 'event-content');
  const details = el('div', 'event-details');

  details.append(
    el(
      'span',
      '',
      `▦ Дата: ${event.date || 'Уточнюється'}`
    ),
    el(
      'span',
      '',
      `◷ Час: ${event.time || 'Уточнюється'}`
    ),
    el(
      'span',
      '',
      `⌖ Місце: ${event.place || 'Уточнюється'}`
    )
  );

  body.append(
    el('h3', '', event.title),
    details,
    el(
      'p',
      'event-description',
      event.description || 'Опис відсутній.'
    )
  );

  card.append(
    makeImage(
      event.banner,
      'event',
      'event-banner',
      `Банер події «${event.title}»`
    ),
    body
  );

  return card;
}

/* ==================== GOOGLE ФОРМИ ==================== */

// Використовуються попередньо заповнені форми.
// Користувач самостійно підтверджує надсилання.

function prefilledURL(form, values) {
  const url = new URL(form.url);

  url.searchParams.set('usp', 'pp_url');

  for (const [key, value] of Object.entries(values)) {
    url.searchParams.set(
      form.entries[key],
      value
    );
  }

  return url.href;
}

function validateName(value) {
  return (
    value.length >= 2 &&
    value.length <= 120 &&
    /\p{L}/u.test(value) &&
    !/[\p{N}\p{Cc}]/u.test(value)
  );
}

function errorText(id, message) {
  setText(id, message);
  show(id, !!message);
}

/* ==================== ЧИТАЦЬКИЙ КВИТОК ==================== */

function newTicketNumber() {
  const bytes = new Uint8Array(10);

  crypto.getRandomValues(bytes);

  const random = Array.from(
    bytes,
    (byte) => byte.toString(16).padStart(2, '0')
  )
    .join('')
    .toUpperCase();

  return `LIB-${new Date().getFullYear()}-${random}`;
}

function ticketQR(number) {
  if (!window.QRCode) {
    throw new Error(
      'Не завантажився QRCode.js. Перевірте з’єднання та перезавантажте сторінку.'
    );
  }

  $('ticket-qr').replaceChildren();

  new window.QRCode($('ticket-qr'), {
    text: number,
    width: 144,
    height: 144,
    colorDark: '#173F35',
    colorLight: '#ffffff',
    correctLevel: window.QRCode.CorrectLevel.M
  });
}

function createTicket(event) {
  event.preventDefault();

  errorText('reader-error', '');

  const name = clean($('reader-name').value);
  const className = clean($('reader-class').value);
  const email = clean($('reader-email').value);

  if (!validateName(name)) {
    return errorText(
      'reader-error',
      'Введіть коректне ПІБ.'
    );
  }

  if (
    !className ||
    !/[0-9]/.test(className) ||
    !/^[\p{L}\p{N}\s\-–]+$/u.test(className)
  ) {
    return errorText(
      'reader-error',
      'Введіть клас, наприклад 10-А.'
    );
  }

  if (
    !email ||
    !$('reader-email').checkValidity()
  ) {
    return errorText(
      'reader-error',
      'Введіть коректний Email.'
    );
  }

  try {
    const current = state.ticket;

    const ticket =
      current &&
      current.name === name &&
      current.className === className &&
      current.email === email
        ? current
        : {
            name,
            className,
            email,
            number: newTicketNumber(),
            date: new Intl.DateTimeFormat(
              'uk-UA',
              {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric'
              }
            ).format(new Date())
          };

    ticketQR(ticket.number);

    state.ticket = ticket;

    setText('ticket-name', ticket.name);
    setText('ticket-class', ticket.className);
    setText('ticket-number', ticket.number);
    setText('ticket-date', ticket.date);

    $('reader-google-link').href = prefilledURL(
      CONFIG.forms.readers,
      {
        number: ticket.number,
        name,
        className,
        email
      }
    );

    $('reader-google-link').hidden = false;

    setText(
      'reader-notice',
      'Квиток створено локально. Для завершення реєстрації відкрий і надішли Google Форму. Сайт не може підтвердити її отримання.'
    );

    setText('ticket-message', '');

    show('ticket-empty', false);
    show('ticket-result', true);

  } catch (error) {
    state.ticket = null;

    show('ticket-empty', true);
    show('ticket-result', false);

    errorText(
      'reader-error',
      error.message || 'Не вдалося створити квиток.'
    );
  }
}

/* ==================== ЗАВАНТАЖЕННЯ PNG ==================== */

async function downloadTicket() {
  if (!state.ticket) return;

  if (!window.html2canvas) {
    setText(
      'ticket-message',
      'Не завантажився html2canvas. Перевірте з’єднання або скористайтеся друком.'
    );

    return;
  }

  const button = $('download-ticket');

  button.disabled = true;

  setText(
    'ticket-message',
    'Готуємо PNG…'
  );

  try {
    const canvas = await window.html2canvas(
      $('ticket'),
      {
        scale: 3,
        backgroundColor: '#173F35',
        logging: false
      }
    );

    const blob = await new Promise(
      (resolve, reject) =>
        canvas.toBlob(
          (value) =>
            value
              ? resolve(value)
              : reject(new Error('PNG не створено.')),
          'image/png'
        )
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = `${state.ticket.number}.png`;

    document.body.append(link);

    link.click();
    link.remove();

    setTimeout(
      () => URL.revokeObjectURL(url),
      30000
    );

    setText(
      'ticket-message',
      'PNG підготовлено. Перевірте завантаження у браузері.'
    );

  } catch {
    setText(
      'ticket-message',
      'Не вдалося створити PNG. Спробуйте ще раз або скористайтеся друком.'
    );

  } finally {
    button.disabled = false;
  }
}

/* ==================== БРОНЮВАННЯ ==================== */

function openBooking(book) {
  if (
    state.booksPhase !== 'ready' ||
    !state.books.includes(book) ||
    fold(book.status) !== 'вільна' ||
    !/^\d+$/.test(book.id)
  ) {
    return;
  }

  state.selectedBook = book;

  $('booking-form').reset();

  show('booking-result', false);

  errorText('booking-error', '');

  $('booking-google-link').removeAttribute('href');

  setText('booking-book-title', book.title);
  setText('booking-book-author', book.author);
  setText('booking-book-id', book.id);

  if (state.ticket) {
    $('booking-name').value = state.ticket.name;
    $('booking-ticket').value = state.ticket.number;
  }

  $('booking-dialog').showModal();

  $('booking-name').focus();
}

function prepareBooking(event) {
  event.preventDefault();

  errorText('booking-error', '');
  show('booking-result', false);

  const book = state.selectedBook;

  if (
    !book ||
    state.booksPhase !== 'ready' ||
    !state.books.includes(book) ||
    fold(book.status) !== 'вільна' ||
    !/^\d+$/.test(book.id)
  ) {
    return errorText(
      'booking-error',
      'Книга недоступна. Оновіть каталог.'
    );
  }

  const name = clean($('booking-name').value);

  const number = clean($('booking-ticket').value);

  if (!validateName(name)) {
    return errorText(
      'booking-error',
      'Введіть коректне ПІБ.'
    );
  }

  if (!/^LIB-\d{4}-[A-Za-z0-9]{1,64}$/i.test(number)) {
    return errorText(
      'booking-error',
      'Введіть номер у форматі LIB-РІК-НОМЕР.'
    );
  }

  $('booking-google-link').href = prefilledURL(
    CONFIG.forms.bookings,
    {
      id: book.id,
      title: book.title,
      name,
      number
    }
  );

  show('booking-result', true);
}

/* ==================== ІНІЦІАЛІЗАЦІЯ САЙТУ ==================== */

function init() {

  // Мобільне меню.

  $('menu-toggle').addEventListener(
    'click',
    () => {
      const open = $('navigation').classList.toggle(
        'is-open'
      );

      $('menu-toggle').setAttribute(
        'aria-expanded',
        String(open)
      );

      $('menu-toggle').setAttribute(
        'aria-label',
        open ? 'Закрити меню' : 'Відкрити меню'
      );
    }
  );

  $('navigation')
    .querySelectorAll('a')
    .forEach((link) =>
      link.addEventListener('click', () => {
        $('navigation').classList.remove('is-open');

        $('menu-toggle').setAttribute(
          'aria-expanded',
          'false'
        );

        $('menu-toggle').setAttribute(
          'aria-label',
          'Відкрити меню'
        );
      })
    );

  // Каталог.

  $('search').addEventListener(
    'input',
    renderBooks
  );

  $('genre').addEventListener(
    'change',
    renderBooks
  );

  $('status').addEventListener(
    'change',
    renderBooks
  );

  $('reset-filters').addEventListener(
    'click',
    resetFilters
  );

  $('refresh-books').addEventListener(
    'click',
    refreshBooks
  );

  $('refresh-events').addEventListener(
    'click',
    refreshEvents
  );

  // Реєстрація читача.

  $('reader-form').addEventListener(
    'submit',
    createTicket
  );

  $('reader-form').addEventListener(
    'input',
    () => {
      if (state.ticket) {
        const current = state.ticket;

        const same =
          clean($('reader-name').value) === current.name &&
          clean($('reader-class').value) === current.className &&
          clean($('reader-email').value) === current.email;

        $('reader-google-link').hidden = !same;

        setText(
          'reader-notice',
          same
            ? 'Квиток створено локально. Для завершення реєстрації відкрий і надішли Google Форму. Сайт не може підтвердити її отримання.'
            : 'Анкету змінено. Створи новий квиток, щоб підготувати актуальну Google Форму. Не реєструйся повторно, якщо бібліотека вже отримала твої дані.'
        );
      }
    }
  );

  $('reader-google-link').addEventListener(
    'click',
    () =>
      setText(
        'reader-notice',
        'Google Форму відкрито в окремій вкладці. Натисни там «Надіслати» лише один раз. Сайт не може перевірити, чи відповідь отримано.'
      )
  );

  // Завантаження та друк квитка.

  $('download-ticket').addEventListener(
    'click',
    downloadTicket
  );

  $('print-ticket').addEventListener(
    'click',
    () => {
      if (state.ticket) window.print();
    }
  );

  // Бронювання книги.

  $('booking-form').addEventListener(
    'submit',
    prepareBooking
  );

  $('booking-form').addEventListener(
    'input',
    () => {
      show('booking-result', false);

      $('booking-google-link').removeAttribute(
        'href'
      );
    }
  );

  $('close-booking').addEventListener(
    'click',
    () => $('booking-dialog').close()
  );

  $('booking-dialog').addEventListener(
    'click',
    (event) => {
      if (event.target === $('booking-dialog')) {
        const rect =
          $('booking-dialog').getBoundingClientRect();

        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          $('booking-dialog').close();
        }
      }
    }
  );

  $('booking-dialog').addEventListener(
    'close',
    () => {
      state.selectedBook = null;

      $('booking-form').reset();

      $('booking-google-link').removeAttribute(
        'href'
      );

      show('booking-result', false);
    }
  );

  // Незалежне завантаження каталогу та подій.

  refreshBooks();
  refreshEvents();
}

init();
