import React from "react";
import { createRoot } from "react-dom/client";
import "./shop.css";

/**
 * Local demo shop: the deterministic system under test for the Automation Studio.
 * Login is a local demonstration flow, not production identity management. No payments exist.
 */

interface Product {
  id: number;
  name: string;
  price: number;
  sku: string;
  stock: number;
  category: string;
  description: string;
}
interface Session {
  token: string;
  displayName: string;
  email: string;
}
interface CartLine {
  productId: number;
  name: string;
  sku: string;
  price: number;
  quantity: number;
}
interface Order {
  id: number;
  customerName: string;
  productId: number;
  quantity: number;
  unitPrice: number;
  total: number;
  createdAt: string;
}

const money = (n: number) => `$${Number(n).toFixed(2)}`;
const drift = (() => {
  try {
    return window.localStorage.getItem("demoFault") === "locator-drift";
  } catch {
    return false;
  }
})();

function useHashRoute(): string {
  const [hash, setHash] = React.useState(window.location.hash || "#/products");
  React.useEffect(() => {
    const on = () => setHash(window.location.hash || "#/products");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function load<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function save(key: string, value: unknown) {
  if (value === null) window.sessionStorage.removeItem(key);
  else window.sessionStorage.setItem(key, JSON.stringify(value));
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

function App() {
  const route = useHashRoute();
  const [session, setSession] = React.useState<Session | null>(() => load<Session>("shop.session"));
  const [cart, setCart] = React.useState<CartLine | null>(() => load<CartLine>("shop.cart"));
  React.useEffect(() => save("shop.session", session), [session]);
  React.useEffect(() => save("shop.cart", cart), [cart]);

  const [path, param] = route.replace(/^#\/?/, "").split("/");
  let view: React.ReactNode;
  if (path === "login") view = <Login onLogin={(s) => { setSession(s); window.location.hash = "#/products"; }} />;
  else if (path === "cart") view = <Cart cart={cart} session={session} onOrdered={(o) => { setCart(null); window.location.hash = `#/order/${o.id}`; }} />;
  else if (path === "order" && param) view = <Confirmation id={param} />;
  else view = <Catalog cartQty={cart?.quantity ?? 0} onAdd={setCart} />;

  return (
    <div className="shop">
      <header className="top">
        <a className="brand" href="#/products">Demo Shop</a>
        <nav aria-label="Main">
          <a href="#/products">Products</a>
          <a href="#/cart" data-testid="cart-link">Cart ({cart?.quantity ?? 0})</a>
          {session ? (
            <>
              <span className="user" data-testid="signed-in-user">{session.displayName}</span>
              <button className="link" onClick={() => setSession(null)}>Sign out</button>
            </>
          ) : (
            <a href="#/login">Sign in</a>
          )}
        </nav>
      </header>
      <main>{view}</main>
      <footer>Local demonstration target · deterministic seed data · no real payments{drift ? " · UI variant B" : ""}</footer>
    </div>
  );
}

function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      onLogin(await api<Session>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card narrow">
      <h1>Sign in</h1>
      <p className="hint">Demo-only accounts: <code>customer@demo.local</code> or <code>qa@demo.local</code>. The password is set by <code>DEMO_USER_PASSWORD</code> on the server.</p>
      <form onSubmit={submit} aria-label="Sign in form">
        <label htmlFor="login-email">Email</label>
        <input id="login-email" data-testid="login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label htmlFor="login-password">Password</label>
        <input id="login-password" data-testid="login-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button type="submit" disabled={busy}>Sign in</button>
        {error && <p role="alert" className="error" data-testid="login-error">{error}</p>}
      </form>
    </section>
  );
}

function Catalog({ cartQty, onAdd }: { cartQty: number; onAdd: (line: CartLine) => void }) {
  const [products, setProducts] = React.useState<Product[] | null>(null);
  const [term, setTerm] = React.useState("");
  const [applied, setApplied] = React.useState("");
  const [loadError, setLoadError] = React.useState("");
  const [qty, setQty] = React.useState<Record<number, string>>({});
  const [cartError, setCartError] = React.useState("");
  const [message, setMessage] = React.useState("");

  React.useEffect(() => {
    setProducts(null);
    api<Product[]>(`/api/products${applied ? `?search=${encodeURIComponent(applied)}` : ""}`)
      .then(setProducts)
      .catch((e: Error) => setLoadError(e.message));
  }, [applied]);

  function add(p: Product) {
    setCartError("");
    setMessage("");
    const raw = qty[p.id] ?? "1";
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10) return setCartError("Quantity must be between 1 and 10");
    if (n > p.stock) return setCartError(`Only ${p.stock} unit(s) available`);
    onAdd({ productId: p.id, name: p.name, sku: p.sku, price: Number(p.price), quantity: n });
    setMessage(`Added ${n} × ${p.name} to cart`);
  }

  return (
    <section>
      <h1>Products</h1>
      <form role="search" className="search" onSubmit={(e) => { e.preventDefault(); setApplied(term.trim()); }}>
        <label htmlFor="search" className="sr-only">Search products</label>
        <input id="search" type="search" placeholder="Search by name, SKU or category" value={term} onChange={(e) => setTerm(e.target.value)} />
        <button type="submit">Search</button>
      </form>
      {loadError && <p role="alert" className="error">{loadError}</p>}
      {cartError && <p role="alert" className="error" data-testid="cart-error">{cartError}</p>}
      {message && <p role="status" className="ok" data-testid="cart-message">{message}</p>}
      {products === null && !loadError && <p>Loading products…</p>}
      {products && (
        <>
          <p data-testid="result-count" className="muted">{products.length} {products.length === 1 ? "product" : "products"}</p>
          {products.length === 0 && <p data-testid="empty-results" className="empty">No products match "{applied}".</p>}
          <div className="grid">
            {products.map((p) => (
              <article key={p.id} className="product" data-testid={`product-card-${p.sku}`}>
                <h2>{p.name}</h2>
                <p className="desc">{p.description}</p>
                <p className="price" data-testid={`product-price-${p.sku}`}>{money(p.price)}</p>
                <p className={p.stock > 0 ? "stock" : "stock out"} data-testid={`product-stock-${p.sku}`}>{p.stock > 0 ? `In stock: ${p.stock}` : "Out of stock"}</p>
                <div className="buy">
                  <label htmlFor={`qty-${p.id}`}>Quantity for {p.name}</label>
                  <input id={`qty-${p.id}`} type="number" min={1} max={10} value={qty[p.id] ?? "1"} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} disabled={p.stock === 0} />
                  <button onClick={() => add(p)} disabled={p.stock === 0} aria-label={`Add ${p.name} to cart`}>Add to cart</button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      <p className="muted small">Cart holds one product line; adding a product replaces it. Current cart quantity: {cartQty}.</p>
    </section>
  );
}

function Cart({ cart, session, onOrdered }: { cart: CartLine | null; session: Session | null; onOrdered: (o: Order) => void }) {
  const [name, setName] = React.useState(session?.displayName ?? "");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  if (!cart) {
    return (
      <section className="card narrow">
        <h1>Your cart</h1>
        <p data-testid="cart-empty">Your cart is empty. <a href="#/products">Browse products</a>.</p>
      </section>
    );
  }
  const total = Math.round(Math.round(cart.price * 100) * cart.quantity) / 100;
  async function place(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const order = await api<Order>("/api/orders", {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.token}` } : {},
        body: JSON.stringify({ customerName: name, productId: cart!.productId, quantity: cart!.quantity })
      });
      onOrdered(order);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card narrow">
      <h1>Your cart</h1>
      <table className="lines">
        <thead><tr><th>Product</th><th>Unit price</th><th>Quantity</th><th>Total</th></tr></thead>
        <tbody>
          <tr data-testid="cart-line">
            <td>{cart.name}</td>
            <td data-testid="cart-unit-price">{money(cart.price)}</td>
            <td data-testid="cart-quantity">{cart.quantity}</td>
            <td data-testid="cart-total">{money(total)}</td>
          </tr>
        </tbody>
      </table>
      {session ? (
        <form onSubmit={place} aria-label="Checkout" data-testid="checkout-form">
          <label htmlFor="customer-name">Name for the order</label>
          <input id="customer-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
          {drift ? (
            <button type="submit" data-testid="submit-order" disabled={busy}>Complete purchase</button>
          ) : (
            <button type="submit" data-testid="place-order" disabled={busy}>Place order</button>
          )}
          {error && <p role="alert" className="error" data-testid="order-error">{error}</p>}
        </form>
      ) : (
        <p className="hint"><a href="#/login">Sign in</a> to place an order.</p>
      )}
    </section>
  );
}

function Confirmation({ id }: { id: string }) {
  const [order, setOrder] = React.useState<Order | null>(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    api<Order>(`/api/orders/${encodeURIComponent(id)}`).then(setOrder).catch((e: Error) => setError(e.message));
  }, [id]);
  if (error) return <p role="alert" className="error" data-testid="order-error">{error}</p>;
  if (!order) return <p>Loading order…</p>;
  return (
    <section className="card narrow">
      <h1>Order confirmed</h1>
      <p data-testid="order-id">Order #{order.id}</p>
      <dl className="facts">
        <dt>Customer</dt><dd data-testid="order-customer">{order.customerName}</dd>
        <dt>Quantity</dt><dd data-testid="order-quantity">{order.quantity}</dd>
        <dt>Total</dt><dd data-testid="order-total">{money(order.total)}</dd>
      </dl>
      <a href="#/products">Continue shopping</a>
    </section>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
