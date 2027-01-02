import { useRoute } from './hooks/useRoute';
import { useEffect, useState } from 'react';
import { PublicStatusPage } from './pages/PublicStatusPage';
import { localInstance } from './lib/config';
import { clearOwnerToken, ownerToken } from './lib/api';
import { OwnerAccess } from './pages/OwnerAccess';
import { Shell } from './components/layout';
import { OverviewPage } from './pages/OverviewPage';
import { MonitorsPage } from './pages/MonitorsPage';
import { DetailPage } from './pages/DetailPage';
import { EditPage, MonitorForm } from './pages/MonitorForm';
import { IncidentsPage } from './pages/IncidentsPage';

export function App() {
  const route = useRoute();
  const [accessRequired, setAccessRequired] = useState(false);
  useEffect(() => {
    const required = () => setAccessRequired(true);
    window.addEventListener('hex:unauthorized', required);
    return () => window.removeEventListener('hex:unauthorized', required);
  }, []);
  if (route.page === 'status') return <PublicStatusPage />;
  if (route.page !== 'overview' && (accessRequired || (!localInstance && !ownerToken())))
    return <OwnerAccess onGranted={() => setAccessRequired(false)} />;
  return (
    <Shell
      route={route}
      onSignOut={() => {
        clearOwnerToken();
        setAccessRequired(true);
      }}
    >
      <PageContent route={route} />
    </Shell>
  );
}

function PageContent({ route }: { route: ReturnType<typeof useRoute> }) {
  switch (route.page) {
    case 'overview':
      return <OverviewPage />;
    case 'monitors':
      return <MonitorsPage />;
    case 'detail':
      if (route.id) return <DetailPage key={route.id} id={route.id} />;
      break;
    case 'edit':
      if (route.id) return <EditPage key={route.id} id={route.id} />;
      break;
    case 'new':
      return <MonitorForm />;
    default:
      break;
  }
  return <IncidentsPage />;
}
