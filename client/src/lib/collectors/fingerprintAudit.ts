import type { FPJSAudit, FingerprintHookAudit } from '../types';

function isNativeFunction(fn: Function): boolean {
  try {
    return Function.prototype.toString.call(fn).includes('[native code]');
  } catch {
    /* code-guard: allow-empty-catch -- throwing toString indicates hooked/non-native function */
    return false;
  }
}

function auditEnvironment(): FingerprintHookAudit {
  const suspectMethods: Function[] = [
    HTMLCanvasElement.prototype.toDataURL,
    CanvasRenderingContext2D.prototype.getImageData,
    CanvasRenderingContext2D.prototype.measureText,
    Function.prototype.toString
  ];

  const hookedMethods: string[] = [];

  suspectMethods.forEach(fn => {
    if (!isNativeFunction(fn)) {
      hookedMethods.push(fn.name || 'anonymous');
    }
  });

  if (hookedMethods.length > 0) {
    return {
      status: 'DANGER',
      methods: hookedMethods
    };
  }

  return { status: 'SAFE', methods: [] };
}

export async function collectFingerprintAudit(): Promise<FPJSAudit> {
  if (typeof window === 'undefined') {
    return {
      hook: {
        status: 'DANGER',
        methods: []
      }
    };
  }

  return {
    hook: auditEnvironment()
  };
}
