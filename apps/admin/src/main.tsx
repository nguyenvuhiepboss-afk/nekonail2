import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const workspace =
  import.meta.env.MODE === 'demo'
    ? import('./DemoWorkspace')
    : import('./AccessWorkspace');

void workspace.then(({ default: Workspace }) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Workspace />
    </StrictMode>,
  );
});
