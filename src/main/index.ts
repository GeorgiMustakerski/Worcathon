import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { createMainWindowOptions } from './window-options'

app.whenReady().then(() => {
  const win = new BrowserWindow(createMainWindowOptions(join(__dirname, '../preload/index.js')))
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
})

app.on('window-all-closed', () => {
  app.quit()
})
