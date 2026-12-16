import { describe, expect, it } from 'vitest'
import { createMainWindowOptions } from '../../src/main/window-options'

describe('createMainWindowOptions', () => {
  it('main window is isolated', () => {
    const prefs = createMainWindowOptions('x').webPreferences
    expect(prefs?.contextIsolation).toBe(true)
    expect(prefs?.nodeIntegration).toBe(false)
    expect(prefs?.sandbox).toBe(true)
    expect(prefs?.webSecurity).toBe(true)
    expect(prefs?.preload).toBe('x')
  })

  it('main window sets no colour', () => {
    const options = createMainWindowOptions('x')
    expect('backgroundColor' in options).toBe(false)
    expect('backgroundMaterial' in options).toBe(false)
  })
})
