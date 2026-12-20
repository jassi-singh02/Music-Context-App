import { useState } from 'react'

// Album cover with a quiet placeholder for missing or broken images.
function Cover({ src, size = 'small' }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span className={`cover cover--${size} cover--empty`} aria-hidden="true" />
  return <img className={`cover cover--${size}`} src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
}

export default Cover
