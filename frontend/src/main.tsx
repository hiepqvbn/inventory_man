import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './registerPwa'
import App from './App'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
