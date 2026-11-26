const { createServer } = require("node:http");

const mailbox = {
  displayName: "Local Fixture",
  mail: "fixture@yageo.com",
  department: "IT",
};

const server = createServer(async (request, response) => {
  if (request.method !== "POST") {
    response.writeHead(405, { allow: "POST" }).end();
    return;
  }
  if (request.url === "/email") {
    request.resume();
    response.writeHead(200, { "content-type": "application/json" }).end('{"simulated":true}');
    return;
  }
  if (request.url !== "/mailbox") {
    response.writeHead(404).end();
    return;
  }

  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > 4096) {
        response.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const { query } = JSON.parse(Buffer.concat(chunks).toString());
    const search = typeof query === "string" ? query.trim().toLowerCase() : "";
    const matches = search && [mailbox.mail, mailbox.displayName.toLowerCase()]
      .some(value => value.includes(search));
    response.writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ users: matches ? [mailbox] : [] }));
  } catch {
    response.writeHead(400).end();
  }
});

server.listen(8790, "127.0.0.1", () => {
  console.log("Local mail stub listening on 127.0.0.1:8790. Email is discarded.");
});
