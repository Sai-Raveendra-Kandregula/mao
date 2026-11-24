import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import "./index.css";

import { router, queryClient } from './router';
import { HeaderProvider } from './context/header';
import { AuthProvider } from './context/auth';

// Render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <HeaderProvider>
            <RouterProvider router={router} />
          </HeaderProvider>
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}
