import { useState } from 'react'
import AlbumsList from './albumslist'
import { apiFetch } from './api'

// Today's view: Last.fm top albums with context, plus the listening report.
// Becomes the Listening tab of the Shelf in Phase 1.
function HomePage() {
  const [period, setPeriod] = useState('7day')
  const [report, setReport] = useState(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState('')

  function handlePeriodChange(next) {
    // A report belongs to one period; clear it when the period changes.
    setReport(null)
    setReportError('')
    setPeriod(next)
  }

  function handleGenerateReport() {
    setReportLoading(true)
    setReportError('')
    apiFetch('/report', { method: 'POST', body: { period } })
      .then(setReport)
      .catch(err => setReportError(err.message))
      .finally(() => setReportLoading(false))
  }

  return (
    <AlbumsList
      key={period}
      period={period}
      onPeriodChange={handlePeriodChange}
      report={report}
      reportLoading={reportLoading}
      reportError={reportError}
      onGenerateReport={handleGenerateReport}
    />
  )
}

export default HomePage
