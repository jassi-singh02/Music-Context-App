const DOWN = 'M7 4v10M7 14l3.5 6c1.4 0 2.5-1.1 2.5-2.5V15h4.6a2 2 0 0 0 2-2.3l-1.1-6.5A2 2 0 0 0 16.5 4H7M4 4h3v10H4z'

// Thumbs down, or up (the same thumb flipped top to bottom).
function ThumbIcon({ down = false, size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="thumb-icon">
      <path d={DOWN} transform={down ? undefined : 'matrix(1 0 0 -1 0 24)'} />
    </svg>
  )
}

export default ThumbIcon
