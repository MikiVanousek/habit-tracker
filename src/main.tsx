import { render } from 'preact'
import { App } from './App'
import { localStore } from './store'
import './style.css'

const root = document.getElementById('app')!

localStore.load().then(
  (entries) => render(<App store={localStore} initial={entries} />, root),
  (err) => render(<p class="banner error">Could not open the local database: {String(err)}</p>, root),
)
