/** Normalize noVNC's Babel CommonJS default export for native ESM and browser bundles. */
import RFBExport from '@novnc/novnc/lib/rfb'

function constructorOf(module: typeof RFBExport | { default: typeof RFBExport }): typeof RFBExport {
  return 'default' in module ? module.default : module
}

/** The upstream RFB client constructor. */
export const RFB = constructorOf(RFBExport)
