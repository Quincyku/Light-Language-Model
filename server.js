require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ALLOWED_FILES = ['vocabulary.json', 'diary.json', 'shell.json'];

app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

app.get('/config', (req, res) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(404).json({ error: 'OPENAI_API_KEY not set' });
  res.json({ apiKey });
});

app.get('/data/:file', (req, res) => {
  const filename = req.params.file;
  if (!ALLOWED_FILES.includes(filename)) {
    return res.status(400).json({ error: 'File not allowed' });
  }
  const filePath = path.join(DATA_DIR, filename);
  fs.readFile(filePath, 'utf8', (err, data) => {
    if (err) return res.status(500).json({ error: 'Failed to read file' });
    res.type('json').send(data);
  });
});

// Delete a vocabulary entry by id or label.
// Accepts { id?: string, label?: string } in the request body.
app.delete('/data/vocabulary.json/entry', (req, res) => {
  const { id, label } = req.body || {};
  if (!id && !label) return res.status(400).json({ error: 'id or label required' });
  const filePath = path.join(DATA_DIR, 'vocabulary.json');
  let existing = { version: 2, total_conversations: 0, entries: [] };
  try {
    existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') return res.status(500).json({ error: 'Failed to read vocabulary' });
  }
  const before = Array.isArray(existing.entries) ? existing.entries : [];
  const after = before.filter(e => !(id && e.id === id) && !(label && e.label === label));
  const removed = before.length - after.length;
  const body = {
    version: existing.version || 2,
    updated_at: new Date().toISOString(),
    total_conversations: existing.total_conversations || 0,
    entries: after
  };
  fs.writeFile(filePath, JSON.stringify(body, null, 2), 'utf8', (err) => {
    if (err) return res.status(500).json({ error: 'Failed to write file' });
    res.json({ ok: true, removed });
  });
});

app.post('/data/:file', (req, res) => {
  const filename = req.params.file;
  if (!ALLOWED_FILES.includes(filename)) {
    return res.status(400).json({ error: 'File not allowed' });
  }
  const filePath = path.join(DATA_DIR, filename);
  let body = req.body;

  // Vocabulary: server owns all read-merge-write logic.
  // Clients send { entries: [...] } and the server merges additively — entries
  // are never deleted, only added or updated (matched by id, then by label).
  if (filename === 'vocabulary.json') {
    let existing = { version: 2, total_conversations: 0, entries: [] };
    try {
      existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('vocabulary.json read error:', err.message);
    }

    const base = Array.isArray(existing.entries) ? [...existing.entries] : [];
    const incoming = Array.isArray(body.entries) ? body.entries : [];

    incoming.forEach(entry => {
      // Match by id first (training entries carry an id), then by label
      const idx = entry.id
        ? base.findIndex(e => e.id === entry.id || e.label === entry.label)
        : base.findIndex(e => e.label === entry.label);
      if (idx >= 0) {
        base[idx] = entry;
      } else {
        base.push(entry);
      }
    });

    body = {
      version: existing.version || 2,
      updated_at: new Date().toISOString(),
      total_conversations: (existing.total_conversations || 0) + 1,
      entries: base
    };
  }

  // Shell-specific write logic
  if (filename === 'shell.json') {
    const shellPath = path.join(DATA_DIR, 'shell.json');
    // Only archive if the client did NOT send a history array
    // (direct writes e.g. for deletion bypass archiving intentionally)
    if (!Array.isArray(body.history)) {
      try {
        const prev = JSON.parse(fs.readFileSync(shellPath, 'utf8'));
        if (prev.description || (prev.zones && prev.zones.length)) {
          body.history = [];
          body.history.unshift({
            archived_at: new Date().toISOString(),
            description: prev.description || '',
            zones: prev.zones || []
          });
          // Carry forward existing history entries
          if (Array.isArray(prev.history)) {
            body.history.push(...prev.history);
          }
        }
      } catch (_) { body.history = []; }
      body.saved_at = new Date().toISOString();
    }
  }

  fs.writeFile(filePath, JSON.stringify(body, null, 2), 'utf8', (err) => {
    if (err) return res.status(500).json({ error: 'Failed to write file' });
    res.json({ ok: true });
  });
});

app.listen(PORT, () => {
  console.log(`Light Language Model running at http://localhost:${PORT}`);
});
