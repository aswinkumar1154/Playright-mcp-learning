import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

interface Product {
  id: string;
  name: string;
  price: number;
  sku: string;
  stock: number;
  category: string;
}

interface ProductForm {
  name: string;
  description: string;
  price: number;
  sku: string;
  stock: number;
  categoryId: string;
}

export default function AdminProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState<ProductForm>({
    name: "",
    description: "",
    price: 0,
    sku: "",
    stock: 0,
    categoryId: ""
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    fetchProducts();
  }, []);

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/products");
      const data = await response.json();
      setProducts(data.products || []);
    } catch (err) {
      console.error("Failed to fetch products");
    } finally {
      setLoading(false);
    }
  };

  const handleAddProduct = () => {
    setForm({
      name: "",
      description: "",
      price: 0,
      sku: `PRD-${Date.now()}`,
      stock: 0,
      categoryId: ""
    });
    setEditingId(null);
    setShowModal(true);
  };

  const handleEditProduct = (product: Product) => {
    setForm({
      name: product.name,
      description: "",
      price: product.price,
      sku: product.sku,
      stock: product.stock,
      categoryId: product.category || ""
    });
    setEditingId(product.id);
    setShowModal(true);
  };

  const handleSaveProduct = async () => {
    try {
      if (editingId) {
        await fetch(`/api/products/${editingId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form)
        });
      } else {
        await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form)
        });
      }
      setShowModal(false);
      fetchProducts();
    } catch (err) {
      console.error("Failed to save product");
    }
  };

  const handleDeleteProduct = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this product?")) return;

    try {
      await fetch(`/api/products/${id}`, { method: "DELETE" });
      fetchProducts();
    } catch (err) {
      console.error("Failed to delete product");
    }
  };

  if (loading) {
    return <div className="page admin-products-page"><div className="loading">Loading products...</div></div>;
  }

  return (
    <div className="page admin-products-page">
      <h1>Manage Products</h1>

      <div className="admin-products-content">
        <button onClick={handleAddProduct} className="btn btn-primary" data-testid="add-product">
          Add Product
        </button>

        <div className="product-table-container" data-testid="product-table">
          <table className="product-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>SKU</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Category</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <td>{product.name}</td>
                  <td>{product.sku}</td>
                  <td>${product.price.toFixed(2)}</td>
                  <td>
                    <span
                      className={product.stock <= 10 ? "low-stock" : ""}
                      data-testid="product-stock"
                    >
                      {product.stock}
                    </span>
                  </td>
                  <td>{product.category}</td>
                  <td>
                    <button
                      onClick={() => handleEditProduct(product)}
                      className="btn btn-secondary btn-small"
                      data-testid="edit-product"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleDeleteProduct(product.id)}
                      className="btn btn-danger btn-small"
                      data-testid="delete-product"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>{editingId ? "Edit Product" : "Add Product"}</h2>
            <form onSubmit={(e) => { e.preventDefault(); handleSaveProduct(); }}>
              <div className="form-group">
                <label>Product Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label>SKU</label>
                <input
                  type="text"
                  value={form.sku}
                  onChange={e => setForm({ ...form, sku: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label>Price ($)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.price}
                  onChange={e => setForm({ ...form, price: parseFloat(e.target.value) || 0 })}
                  required
                  data-testid="price-input"
                />
              </div>

              <div className="form-group">
                <label>Stock</label>
                <input
                  type="number"
                  value={form.stock}
                  onChange={e => setForm({ ...form, stock: parseInt(e.target.value) || 0 })}
                  required
                  data-testid="stock-input"
                />
              </div>

              <div className="form-actions">
                <button type="button" onClick={() => setShowModal(false)} className="btn btn-secondary">
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}