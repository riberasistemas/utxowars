// Comodidades de este navegador (saldo de fichas, preferencias). Si el almacenamiento
// está bloqueado o en modo privado, la demo funciona igual con los valores por defecto.

export const local = {
  leer(clave, porDefecto) {
    try {
      const v = localStorage.getItem(clave);
      return v === null ? porDefecto : JSON.parse(v);
    } catch {
      return porDefecto;
    }
  },
  guardar(clave, valor) {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      // sin almacenamiento: no pasa nada
    }
  },
};

export const sesionTemporal = {
  leer(clave) {
    try {
      return JSON.parse(sessionStorage.getItem(clave) || "null");
    } catch {
      return null;
    }
  },
  guardar(clave, valor) {
    try {
      if (valor === null) sessionStorage.removeItem(clave);
      else sessionStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      // sin sessionStorage: no se podrá recuperar la partida al recargar
    }
  },
};
