const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (request.method === "GET" && path === "/api/documents") {
      const result = await env.DB.prepare(
        "SELECT id,title,filename,created_at FROM documents ORDER BY created_at DESC LIMIT 100"
      ).all();
      return json(result.results);
    }

    if (request.method === "GET" && path.startsWith("/api/file/")) {
      const id = path.split("/").pop();
      const doc = await env.DB.prepare(
        "SELECT filename,object_key FROM documents WHERE id=?"
      ).bind(id).first();

      if (!doc) return json({ error: "سند پیدا نشد" }, 404);

      const file = await env.FILES.get(doc.object_key);
      if (!file) return json({ error: "فایل پیدا نشد" }, 404);

      const headers = new Headers();
      file.writeHttpMetadata(headers);
      headers.set("Content-Disposition",
        "attachment; filename*=UTF-8''" + encodeURIComponent(doc.filename));

      return new Response(file.body, { headers });
    }

    if (request.method === "POST" && path === "/api/visitor") {
      const body = await request.json();
      const name = String(body.name || "").trim();
      const age = Number(body.age);

      if (!name || name.length > 60 ||
          !Number.isInteger(age) || age < 1 || age > 120) {
        return json({ error: "اطلاعات نامعتبر است" }, 400);
      }

      await env.DB.prepare(
        "INSERT INTO visitors (name,age) VALUES (?,?)"
      ).bind(name, age).run();

      return json({ success: true });
    }

    if (path.startsWith("/api/admin/")) {
      if (!env.ADMIN_PASSWORD ||
          request.headers.get("x-admin-password") !== env.ADMIN_PASSWORD) {
        return json({ error: "رمز مدیریت اشتباه است" }, 401);
      }

      if (request.method === "GET" && path === "/api/admin/visitors") {
        const result = await env.DB.prepare(
          "SELECT id,name,age,created_at FROM visitors ORDER BY id DESC LIMIT 200"
        ).all();
        return json(result.results);
      }

      if (request.method === "POST" && path === "/api/admin/upload") {
        const form = await request.formData();
        const file = form.get("file");
        const title = String(form.get("title") || "").trim();

        if (!file || typeof file === "string" || !title) {
          return json({ error: "عنوان و فایل لازم است" }, 400);
        }

        if (file.size > 10 * 1024 * 1024) {
          return json({ error: "حداکثر حجم فایل ۱۰ مگابایت است" }, 413);
        }

        const id = crypto.randomUUID();
        const key = id + "-" + file.name.replace(/[^a-zA-Z0-9._-]/g, "_");

        await env.FILES.put(key, file.stream(), {
          httpMetadata: {
            contentType: file.type || "application/octet-stream"
          }
        });

        await env.DB.prepare(
          "INSERT INTO documents (id,title,filename,object_key) VALUES (?,?,?,?)"
        ).bind(id, title, file.name, key).run();

        return json({ success: true, id });
      }
    }

    return json({ error: "مسیر پیدا نشد" }, 404);
  }
};
