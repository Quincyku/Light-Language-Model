// Diary view — renders sessions as expandable conversation cards
const Diary = (() => {
  async function load() {
    const container = document.getElementById('diary-entries');
    container.innerHTML = '';

    try {
      const raw = await (await fetch('/data/diary.json')).json();

      // Handle old flat format [{timestamp, content}] gracefully
      let sessions;
      if (Array.isArray(raw) && raw.length > 0 && raw[0].content !== undefined && !raw[0].entries) {
        sessions = [{
          id: 'archive',
          name: 'Earlier conversations',
          started_at: raw[0]?.timestamp,
          entries: raw
        }];
      } else {
        sessions = Array.isArray(raw) ? raw : [];
      }

      if (sessions.length === 0) {
        container.innerHTML = `<div class="diary-empty">
          The diary is empty.<br/>Start a conversation with the lamp.
        </div>`;
        return;
      }

      // Newest sessions first
      [...sessions].reverse().forEach(session => {
        container.appendChild(renderSession(session));
      });
    } catch {
      container.innerHTML = `<div class="diary-empty">Failed to load diary.</div>`;
    }
  }

  function renderSession(session) {
    const entries = session.entries || [];

    const wrap = document.createElement('div');
    wrap.className = 'diary-session';

    const header = document.createElement('div');
    header.className = 'diary-session-header';

    const headerText = document.createElement('div');
    headerText.className = 'diary-session-header-text';

    const nameEl = document.createElement('div');
    nameEl.className = 'diary-session-name';
    nameEl.textContent = session.name || 'Untitled conversation';

    const meta = document.createElement('div');
    meta.className = 'diary-session-meta';
    const count = entries.length;
    meta.textContent = `${formatDate(session.started_at)} · ${count} reflection${count !== 1 ? 's' : ''}`;

    headerText.appendChild(nameEl);
    headerText.appendChild(meta);

    const chevron = document.createElement('div');
    chevron.className = 'diary-session-chevron';
    chevron.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path d="M3.5 5.5l3.5 3.5 3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

    header.appendChild(headerText);
    header.appendChild(chevron);

    const entriesWrap = document.createElement('div');
    entriesWrap.className = 'diary-session-entries';

    entries.forEach(entry => {
      const el = document.createElement('div');
      el.className = 'diary-entry';
      el.innerHTML = `
        <div class="diary-timestamp">${formatDate(entry.timestamp)}</div>
        <div class="diary-text">${escapeHtml(entry.content)}</div>
      `;
      entriesWrap.appendChild(el);
    });

    wrap.appendChild(header);
    wrap.appendChild(entriesWrap);

    header.addEventListener('click', () => {
      wrap.classList.toggle('open');
    });

    return wrap;
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
    } catch { return iso; }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
  }

  return { load };
})();
