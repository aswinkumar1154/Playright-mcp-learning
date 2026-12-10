import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

interface Product {
  id: string;
  name: string;
  price: number;
  sku: string;
  stock: number;
  description: string;
  category: string;
}

export default function Products() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sort, setSort] = useState("name");
  const [loading, setLoading] = useState(true);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    fetchProducts();
  }, [searchParams]);

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.length > 0) params.set("search", search);
      if (categoryFilter) params.set("category", categoryFilter);
      params.set("sort", sort);

      const response = await fetch(`/api/products?${params.toString()}`);
      const data = await response.json();
      setProducts(data.products || []);
    } catch (err) {
      console.error("Failed to fetch products");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams();
    if (search.length > 0) params.set("search", search);
    if (categoryFilter) params.set("category", categoryFilter);
    params.set("sort", sort);
    setSearchParams(params);
  }, [search, categoryFilter, sort]);

  useEffect(() => {
    const handleSearch = () => {
      fetchProducts();
    };
    const timeout = setTimeout(handleSearch, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  return (
    <div className="page products-page">
      <h1>Products</h1>

      <div className="controls">
        <div className="search-filter">
          <input
            type="text"
            placeholder="Search products..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="search-input"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            data-testid="category-filter"
          >
            <option value="">All Categories</option>
            <option value="electronics">Electronics</option>
            <option value="accessories">Accessories</option>
            <option value="home">Home & Garden</option>
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            data-testid="sort-select"
          >
            <option value="name">Sort by Name</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="stock">In Stock</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="loading">Loading products...</div>
      ) : products.length === 0 ? (
        <div className="no-results" data-testid="no-results">No products found</div>
      ) : (
        <div className="product-grid" data-testid="results">
          {products.map((product) => (
            <div key={product.id} className="product-card" data-testid="product-card" data-sku={product.sku}>
              <h3 className="product-name">{product.name}</h3>
              <p className="product-price" data-testid="product-price">${product.price.toFixed(2)}</p>
              <p className="product-category" data-testid="product-category">{product.category}</p>
              <p className="product-stock" data-testid="product-stock">Stock: {product.stock}</p>
              <Link
                to={`/products/${product.id}`}
                className="view-details btn btn-secondary"
                data-testid="view-details"
              >
                View Details
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}