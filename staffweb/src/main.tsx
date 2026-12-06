import { createRoot } from 'react-dom/client'
import { createRootRoute, createRoute, createRouter, RouterProvider, Navigate, Link } from '@tanstack/react-router'
import { PageHeading, StaffShell } from './auth'
import { UploadPage } from './upload'
import { WorklistPage } from './worklist'
import './styles.css'

const root = createRootRoute({
  component: StaffShell,
  notFoundComponent: () => <>
    <PageHeading title="Page unavailable" />
    <Link to="/staff" className="button">Open worklist</Link>
  </>,
})

const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <Navigate to="/staff" /> })
const worklist = createRoute({ getParentRoute: () => root, path: '/staff', component: WorklistPage })
const upload = createRoute({
  getParentRoute: () => root,
  path: '/staff/upload',
  validateSearch: (search: Record<string, unknown>): { importId?: string } => ({
    importId: typeof search.importId === 'string' ? search.importId : undefined,
  }),
  component: () => <UploadPage importId={upload.useSearch().importId} />,
})
const router = createRouter({ routeTree: root.addChildren([index, worklist, upload]) })

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}

createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />)
