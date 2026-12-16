import ListPage from './ListPage'

// Home: the collection grid (first 20, in your order), with See all for the rest.
function CollectionPage() {
  return <ListPage view="collection" limit={20} seeAllTo="/collection/all" />
}

export default CollectionPage
