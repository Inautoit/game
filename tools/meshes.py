"""Simplificar mallas sin perder su sombreado y formas sencillas de interior. Necesita meshoptimizer."""
import ctypes, meshoptimizer
import numpy as np

from meshoptimizer._loader import lib
_c = ctypes; lib.meshopt_simplifyWithAttributes.argtypes = [_c.POINTER(_c.c_uint)] * 2 + [_c.c_size_t, _c.POINTER(_c.c_float), _c.c_size_t, _c.c_size_t, _c.POINTER(_c.c_float), _c.c_size_t, _c.POINTER(_c.c_float), _c.c_size_t, _c.POINTER(_c.c_ubyte), _c.c_size_t, _c.c_float, _c.c_uint, _c.POINTER(_c.c_float)]
lib.meshopt_simplifyWithAttributes.restype = _c.c_size_t      # el paquete no declara estos tipos

def join(L):
    o, V, W, I = 0, [], [], []
    for P, N, J in L: V.append(P); W.append(N); I.append(J + o); o += len(P)
    return np.concatenate(V), np.concatenate(W), np.concatenate(I)
def take(P, N, I, s): u, i = np.unique(I[s], return_inverse=True); return P[u], N[u], i.reshape(-1, 3)
def slim(P, N, I, n, err=.003):
    """Deja unos n triángulos sin mover vértices, para conservar las normales."""
    if len(I) <= n: return P, N, I
    pf = np.round(P, 5).astype(np.float32); _, f, inv = np.unique(np.concatenate([pf, np.round(N, 1)], 1), axis=0, return_index=True, return_inverse=True); J = inv.reshape(-1)[I]
    J = J[(J[:, 0] != J[:, 1]) & (J[:, 1] != J[:, 2]) & (J[:, 0] != J[:, 2])]; V = np.ascontiguousarray(pf[f]); A = np.ascontiguousarray(N[f].astype(np.float32)); src = J.astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32)
    m = meshoptimizer.simplify_with_attributes(dst, src, V, A, np.array([.4, .4, .4], np.float32), vertex_lock=np.zeros(len(V), np.uint8), target_index_count=n * 3, target_error=ctypes.c_float(err), result_error=e)
    return take(V.astype(float), A.astype(float), dst[:m].reshape(-1, 3).astype(np.int64), slice(None)) if m < n * 3.9 else melt(P, I, n, max(err, .012))
def melt(P, I, n, err, crease=.72):
    """Para piezas facetadas: une vértices por posición, simplifica y rehace las normales, con arista viva a partir de unos 44 grados."""
    _, f, inv = np.unique(np.round(P, 4), axis=0, return_index=True, return_inverse=True); V = np.ascontiguousarray(P[f].astype(np.float32)); J = inv.reshape(-1)[I]; J = J[(J[:, 0] != J[:, 1]) & (J[:, 1] != J[:, 2]) & (J[:, 0] != J[:, 2])]
    src = J.astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32); m = meshoptimizer.simplify(dst, src, V, target_index_count=n * 3, target_error=err, result_error=e); T = dst[:m].reshape(-1, 3).astype(np.int64)
    Q = V.astype(float)[T]; F = np.cross(Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0]); L = np.linalg.norm(F, axis=1); ok = L > 1e-12; T, Q, F = T[ok], Q[ok], F[ok]; U = F / L[ok][:, None]; at = {}
    for i, t in enumerate(T):
        for v in t: at.setdefault(int(v), []).append(i)
    N = np.zeros((len(T), 3, 3))
    for i, t in enumerate(T):
        for k, v in enumerate(t): q = np.array(at[int(v)]); N[i, k] = F[q[U[q] @ U[i] > crease]].sum(0)
    N = N.reshape(-1, 3); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; return Q.reshape(-1, 3), N, np.arange(len(N)).reshape(-1, 3)

def ball(c, r, p=.35, a=0., nu=18, nv=12):
    """Superelipsoide: una caja de cantos redondos. a: inclinación hacia atrás."""
    u, v = np.meshgrid(np.linspace(-np.pi, np.pi, nu + 1), np.linspace(-np.pi / 2, np.pi / 2, nv + 1)); sp = lambda x, e: np.sign(x) * abs(x) ** e
    P = np.stack([sp(np.cos(v), p) * sp(np.cos(u), p), sp(np.sin(v), p), sp(np.cos(v), p) * sp(np.sin(u), p)], -1).reshape(-1, 3); N = np.stack([sp(np.cos(v), 2 - p) * sp(np.cos(u), 2 - p) / r[0], sp(np.sin(v), 2 - p) / r[1], sp(np.cos(v), 2 - p) * sp(np.sin(u), 2 - p) / r[2]], -1).reshape(-1, 3); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    q = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]]); i = np.arange(nv)[:, None] * (nu + 1) + np.arange(nu); i = i.ravel(); I = np.concatenate([np.stack([i, i + nu + 1, i + 1], 1), np.stack([i + 1, i + nu + 1, i + nu + 2], 1)]); return (P * r) @ q.T + c, N @ q.T, I
def arch(x0, x1, y, z, r, nu=20):
    """Paso de rueda: media caña negra, para que por el hueco no se vea el paisaje."""
    u = np.linspace(-.25, np.pi + .25, nu + 1); c = np.stack([0 * u, np.sin(u), np.cos(u)], 1); P = np.concatenate([c * r + [x, y, z] for x in (x0, x1)] + [[[x0, y, z]], c * r + [x0, y, z]]); i = np.arange(nu); a, b = i, i + nu + 1; o = 2 * nu + 2
    return P, np.concatenate([-c, -c, np.tile([np.sign(x1 - x0), 0., 0.], (nu + 2, 1))]), np.concatenate([np.stack([a, a + 1, b], 1), np.stack([a + 1, b + 1, b], 1), np.stack([0 * i + o, o + 1 + i, o + 2 + i], 1)])
def ring(R0, r, nu=40, nv=10):
    u, v = (a.ravel() for a in np.meshgrid(np.arange(nu + 1) * 2 * np.pi / nu, np.arange(nv + 1) * 2 * np.pi / nv)); N = np.stack([np.cos(v) * np.cos(u), np.cos(v) * np.sin(u), np.sin(v)], 1); i = (np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)).ravel()
    return N * r + np.stack([np.cos(u), np.sin(u), 0 * u], 1) * R0, N, np.concatenate([np.stack([i, i + 1, i + nu + 1], 1), np.stack([i + 1, i + nu + 2, i + nu + 1], 1)])
