export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace('/api/', '');

  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };

  try {
    // 1. Lấy danh sách 41 xe và 50 lịch sử gần nhất
    if (request.method === 'GET' && path === 'data') {
      const { results: trucks } = await env.DB.prepare('SELECT * FROM trucks ORDER BY id ASC').all();
      const { results: logs } = await env.DB.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 50').all();
      return new Response(JSON.stringify({ trucks, logs }), { headers });
    }

    // 2. Cộng 1 lượt tác nghiệp cho xe
    if (request.method === 'POST' && path === 'dispatch') {
      const { truck_id, task_key, task_name } = await request.json();
      const validKeys = ['t1', 't2', 't3', 't4', 't5', 't6'];
      if (!validKeys.includes(task_key)) {
        return new Response(JSON.stringify({ error: 'Lệnh không hợp lệ' }), { status: 400, headers });
      }

      const truck = await env.DB.prepare('SELECT * FROM trucks WHERE id = ?').bind(truck_id).first();
      if (!truck) return new Response(JSON.stringify({ error: 'Không tìm thấy xe' }), { status: 404, headers });

      await env.DB.batch([
        env.DB.prepare(`UPDATE trucks SET ${task_key} = ${task_key} + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(truck_id),
        env.DB.prepare('INSERT INTO logs (truck_id, plate, driver, task_key, task_name) VALUES (?, ?, ?, ?, ?)').bind(truck.id, truck.plate, truck.driver, task_key, task_name)
      ]);

      return new Response(JSON.stringify({ success: true }), { headers });
    }

    // 3. Đổi trạng thái xe (ready / neo / off)
    if (request.method === 'POST' && path === 'status') {
      const { truck_id, status } = await request.json();
      await env.DB.prepare('UPDATE trucks SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(status, truck_id).run();
      return new Response(JSON.stringify({ success: true }), { headers });
    }

    // 4. Hoàn tác lệnh gần nhất
    if (request.method === 'POST' && path === 'undo') {
      const lastLog = await env.DB.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 1').first();
      if (!lastLog) return new Response(JSON.stringify({ error: 'Không có lịch sử để hoàn tác' }), { status: 400, headers });

      await env.DB.batch([
        env.DB.prepare(`UPDATE trucks SET ${lastLog.task_key} = MAX(0, ${lastLog.task_key} - 1) WHERE id = ?`).bind(lastLog.truck_id),
        env.DB.prepare('DELETE FROM logs WHERE id = ?').bind(lastLog.id)
      ]);

      return new Response(JSON.stringify({ success: true }), { headers });
    }

    // 5. Chốt ngày mới (Reset toàn bộ lượt về 0, giữ lại xe nghỉ nếu cần hoặc đưa về sẵn sàng)
    if (request.method === 'POST' && path === 'reset') {
      await env.DB.batch([
        env.DB.prepare('UPDATE trucks SET t1=0, t2=0, t3=0, t4=0, t5=0, t6=0, updated_at = CURRENT_TIMESTAMP'),
        env.DB.prepare('DELETE FROM logs')
      ]);
      return new Response(JSON.stringify({ success: true }), { headers });
    }

    return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404, headers });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers });
  }
}
