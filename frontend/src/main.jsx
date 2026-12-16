import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ResidentPortal from './ResidentPortal.jsx'

const page = window.location.pathname.replace(/\/+$/, '')
const isStaffPage = page.endsWith('/staff')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isStaffPage ? <App /> : <ResidentPortal />}
  </StrictMode>,
)
