declare global {
  interface Window {
    EARTH_CONFIG?: { ionToken?: string }
  }
}

export const ionToken: string = window.EARTH_CONFIG?.ionToken?.trim() ?? ''
