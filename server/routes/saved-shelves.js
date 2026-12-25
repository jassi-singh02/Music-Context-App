const express = require('express');
const { ValidationError } = require('../lib/shelf-rules');
const { parseShelfInput } = require('../lib/saved-shelves');

const ID = /^\d{1,12}$/;

function handle(fn) {
  return async (req, res) => {
    try {
      if (req.params.id !== undefined && !ID.test(req.params.id)) throw new ValidationError('Invalid id');
      await fn(req, res);
    } catch (error) {
      if (error instanceof ValidationError) return res.status(400).json({ error: error.message });
      console.error('Saved shelves:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

// Saved shelves (round 6e). GET /api/collection also returns them, so the
// Shelves page needs no extra request.
function savedShelvesRouter({ savedShelves }) {
  const router = express.Router();
  const duplicate = (res, shelf) => res.status(409).json({ error: `Already saved as “${shelf.name}”.`, duplicate: shelf });

  router.get('/', handle(async (req, res) => {
    res.json({ shelves: await savedShelves.list() });
  }));

  // { name, filters, sort, style? } → 201 { shelf }; the same rules as another shelf: 409 { duplicate }.
  router.post('/', handle(async (req, res) => {
    const result = await savedShelves.create(parseShelfInput(req.body));
    if (result.duplicate) return duplicate(res, result.duplicate);
    res.status(201).json(result);
  }));

  // The full order: { ids } with every saved shelf once.
  router.put('/order', handle(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 500 || !ids.every(id => ID.test(String(id)))) throw new ValidationError('ids must be a list of shelf ids');
    const numbers = ids.map(Number);
    if (new Set(numbers).size !== numbers.length) throw new ValidationError('ids has repeats');
    if (!(await savedShelves.reorder(numbers))) return res.status(409).json({ error: 'Your shelves changed in another tab. Reload and try again.' });
    res.status(204).end();
  }));

  // Any of { name, filters, sort, style }.
  router.patch('/:id', handle(async (req, res) => {
    const result = await savedShelves.update(Number(req.params.id), parseShelfInput(req.body, { partial: true }));
    if (!result) return res.status(404).json({ error: 'No such shelf' });
    if (result.duplicate) return duplicate(res, result.duplicate);
    res.json(result);
  }));

  router.delete('/:id', handle(async (req, res) => {
    if (!(await savedShelves.remove(Number(req.params.id)))) return res.status(404).json({ error: 'No such shelf' });
    res.status(204).end();
  }));

  return router;
}

module.exports = savedShelvesRouter;
