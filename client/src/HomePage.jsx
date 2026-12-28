import { useState } from 'react'
import AlbumsList from './albumslist'

// The History tab: Last.fm top albums (your listening history) with shelf actions.
function HomePage() {
  const [period, setPeriod] = useState('7day')

  return <AlbumsList key={period} period={period} onPeriodChange={setPeriod} />
}

export default HomePage
