// Personal tags (round 6d): API helpers and the list of tags you've used,
// shared by every tag box on the page.
import { apiFetch } from './api'

let cached = null

// [{ id, name, count }] A–Z. Fetched once; pass refresh after a change.
export function fetchTags({ refresh = false } = {}) {
  if (!cached || refresh) {
    cached = apiFetch('/tags').then(d => d.tags).catch(err => { cached = null; throw err })
  }
  return cached
}

export function forgetTags() {
  cached = null
}

// What adding a name would do: { name, key, existing? , suggestion? }.
export function checkTag(name) {
  return apiFetch(`/tags/check?name=${encodeURIComponent(name)}`)
}

export async function addTagToEntry(entryId, name) {
  const result = await apiFetch(`/shelf/${entryId}/tags`, { method: 'POST', body: { name } })
  forgetTags()
  return result.tags
}

export async function removeTagFromEntry(entryId, tagId) {
  const result = await apiFetch(`/shelf/${entryId}/tags/${tagId}`, { method: 'DELETE' })
  forgetTags()
  return result.tags
}

// Throws with status 409 and data { conflict, albums } when the new name is
// another tag's, unless merge.
export async function renameTag(id, name, { merge = false } = {}) {
  const result = await apiFetch(`/tags/${id}`, { method: 'PATCH', body: { name, ...(merge ? { merge: true } : {}) } })
  forgetTags()
  return result
}

export async function deleteTag(id) {
  await apiFetch(`/tags/${id}`, { method: 'DELETE' })
  forgetTags()
}
