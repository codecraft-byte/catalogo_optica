// Se ejecuta en el servidor de Vercel: la clave nunca llega al navegador
// y solo envía los campos listados abajo (nunca el precio).
module.exports = async (req, res) => {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  const bucket = process.env.SUPABASE_BUCKET || '';
  const headers = { apikey: key };
  if (key && key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  async function leer(consulta) {
    const filas = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await fetch(`${base}/rest/v1/${consulta}&limit=1000&offset=${offset}`, { headers });
      if (!r.ok) throw new Error(await r.text());
      const lote = await r.json();
      filas.push(...lote);
      if (lote.length < 1000) return filas;
    }
  }

  const urlFoto = u => /^https?:/.test(u) ? u
    : `${base}/storage/v1/object/public/${bucket ? bucket + '/' : ''}${u}`;

  try {
    const [sucursales, inventario] = await Promise.all([
      leer('sucursales?select=id,nombre,direccion,celular&is_active=eq.true&order=id'),
      leer('inventario_sucursal?select=id_sucursal,productos!inner(id,codigo_producto,nombre,descripcion,marca,modelo,color,categorias(nombre),imagenes_productos!inner(url,imagen_principal))&stock=gt.0&productos.is_active=eq.true&order=id')
    ]);
    const productos = {};
    const porSucursal = {};
    for (const { id_sucursal, productos: p } of inventario) {
      const fotos = p.imagenes_productos
        .filter(f => f.url && f.url.trim())
        .sort((a, b) => Number(b.imagen_principal) - Number(a.imagen_principal))
        .map(f => urlFoto(f.url.trim()));
      if (!fotos.length) continue;
      productos[p.id] = {
        codigo: p.codigo_producto, nombre: p.nombre, marca: p.marca, modelo: p.modelo,
        color: p.color, material: p.descripcion, categoria: p.categorias?.nombre, fotos
      };
      (porSucursal[id_sucursal] ||= new Set()).add(p.id);
    }
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
    res.status(200).json({
      productos,
      sucursales: sucursales.map(s => ({ ...s, productos: [...(porSucursal[s.id] || [])] }))
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'No se pudo cargar el catálogo' });
  }
};