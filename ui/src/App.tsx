import { useQuery } from '@tanstack/react-query'
import { getHealth } from './api/client'
import { SiteMap } from './components/SiteMap'

export default function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth })

  const status = health.isPending ? 'checking' : health.isError ? 'unreachable' : health.data.status

  return (
    <main
      style={{ fontFamily: 'system-ui, sans-serif', margin: '0 auto', maxWidth: 1100, padding: 24 }}
    >
      <h1>Fantasy Water League</h1>
      <p>API: {status}</p>
      <SiteMap />
    </main>
  )
}
