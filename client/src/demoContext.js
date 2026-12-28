import { createContext, useContext } from 'react'

// True in the public demo (server/demo), whose session says so. False in the
// real app, where none of the demo's screens or wording show.
export const DemoContext = createContext(false)
export const useDemo = () => useContext(DemoContext)
