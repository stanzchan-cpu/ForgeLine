/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorBoundary } from './components/ErrorBoundary';
import { ErpProvider } from './context/ErpContext';
import { AuthGate } from './components/AuthGate';
import { ErpShell } from './components/ErpShell';

export default function App() {
  return (
    <ErrorBoundary>
      <ErpProvider>
        <AuthGate>
          <ErpShell />
        </AuthGate>
      </ErpProvider>
    </ErrorBoundary>
  );
}
