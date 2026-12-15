const { fetchJson, UpstreamError } = require('./http');

const VALID_PERIODS = ['7day', '1month', '3month', '6month', '12month', 'overall'];
const PERIOD_LABELS = {
  '7day': 'Last 7 days',
  '1month': 'Last month',
  '3month': 'Last 3 months',
  '6month': 'Last 6 months',
  '12month': 'Last 12 months',
  overall: 'All time',
};

function isValidPeriod(period) {
  return VALID_PERIODS.includes(period);
}

function createLastfmClient({ apiKey, username }) {
  async function getTopAlbums(period, limit) {
    if (!isValidPeriod(period)) throw new Error(`Invalid period: ${period}`);

    const params = new URLSearchParams({
      method: 'user.gettopalbums',
      user: username,
      period,
      limit: String(limit),
      api_key: apiKey,
      format: 'json',
    });

    let data;
    try {
      data = await fetchJson(`https://ws.audioscrobbler.com/2.0/?${params}`);
    } catch (error) {
      // Last.fm reports its own errors as JSON with an HTTP error status.
      const message = error.body?.message;
      throw new UpstreamError(message ? `Last.fm: ${message}` : error.message, { status: error.status });
    }
    if (data.error) {
      throw new UpstreamError(`Last.fm: ${data.message || 'unknown error'}`);
    }

    // Last.fm returns an object instead of an array when there's exactly one album.
    const albums = data.topalbums?.album ?? [];
    return Array.isArray(albums) ? albums : [albums];
  }

  return { getTopAlbums };
}

module.exports = { createLastfmClient, isValidPeriod, VALID_PERIODS, PERIOD_LABELS };
