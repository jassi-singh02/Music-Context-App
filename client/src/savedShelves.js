// Saved shelves (R6e): API helpers. GET /api/collection returns the list.
import { apiFetch } from './api'

// { name, filters, sort } → { shelf }. Same rules as another shelf: throws
// with status 409 and data.duplicate.
export function createShelf(shelf) {
  return apiFetch('/shelves', { method: 'POST', body: shelf })
}

export function updateShelf(id, patch) {
  return apiFetch(`/shelves/${id}`, { method: 'PATCH', body: patch })
}

export function deleteShelf(id) {
  return apiFetch(`/shelves/${id}`, { method: 'DELETE' })
}

export function reorderShelves(ids) {
  return apiFetch('/shelves/order', { method: 'PUT', body: { ids } })
}
