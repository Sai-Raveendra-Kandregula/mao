import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import "./index.css";

import { router } from './router';
import { HeaderProvider } from './context/header';

const queryClient = new QueryClient()

// Render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <HeaderProvider>
          <RouterProvider router={router} />
        </HeaderProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}