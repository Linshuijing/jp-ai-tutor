import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";

async function server(db) {
  const probe = createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("../.qw-pages/publish/",import.meta.url),
    env: {...process.env, PORT:String(port), BIND_HOST:"127.0.0.1", STUDY_DB_PATH:db},
    windowsHide:true
  });
  await once(child.stdout,"data");
  return {
    url: "http://127.0.0.1:" + port + "/api/account/",
    async stop() { child.kill(); await once(child,"close"); },
  };
}

test("注册、资料、分用户保存、并发版本、重启恢复与退出", async () => {
  const dir = await mkdtemp(join(tmpdir(),"jp-user-"));
  const db = join(dir,"test.sqlite3");
  let app = await server(db);
  function client() {
    let cookie = "", marker = "";
    return async (action, data, status=200) => {
      const res = await fetch(app.url + action, {
        method:data ? "POST":"GET", body:data ? JSON.stringify(data) : undefined,
        headers:{"Content-Type":"application/json", "X-Study-Client":"web","X-Study-Session":marker, cookie}
      });
      const result = await res.json();
      assert.equal(res.status,status,JSON.stringify(result));
      if (res.headers.has("set-cookie")) {
        assert.match(res.headers.get("set-cookie"),/HttpOnly/);
        cookie = res.headers.get("set-cookie").split(";")[0];
      }
      if (result.marker) marker = result.marker;
      return result;
    };
  }
  const a=client(), b=client(), other=client();
  const credentials={username:"Student_a",password:"example-private-test",nickname:"青空"};
  const value = JSON.stringify({marked:true,card:{reps:1},attempts:[
    {at:125,choice:"例题",correct:false,grade:1,due:250},
    {at:250,choice:"苦情",correct:true,grade:3,due:450,mode:"recall"}
  ]});
  const changes = [{key:"jlpt/n2-library/苦情",version:0,value},
    {key:"note/id1",version:0,value:JSON.stringify({title:"我的笔记"})}];
  changes.push({key:"jp203.reading.v1",version:0,value:JSON.stringify({current:null,archive:[{created:1}]})},
    {key:"jp203.n2exam.v1",version:0,value:JSON.stringify({answers:{55:2}})});
  try {
    assert.equal((await a("session")).user,null);
    await a("save",{changes},401);
    await a("register",{...credentials,password:"a"},400);
    await a("register",credentials);
    const session=await a("session");
    assert.equal(session.user.nickname,"青空");
    assert.deepEqual(session.items,{});
    await a("profile",{nickname:"五月",target:"203"});
    await a("save",{changes});
    await b("register",{...credentials,username:"student_a"},409);
    await b("register",{...credentials,username:"student_b"});
    assert.deepEqual((await b("session")).items,{});
    await b("save",{changes:[{key:"note/id1",version:0,value:'{"title":"另一账号"}'}]});
    await other("login",{...credentials,password:"wrong-pass"},401);
    await other("login",credentials);
    assert.equal((await other("session")).user.nickname,"五月");
    await other("save",{changes:[{key:"note/no",value:"{}",version:0},changes[1]]},409);
    await app.stop();
    app=await server(db);
    const restored=await a("session");
    for(const c of changes.slice(2)) assert.equal(restored.items[c.key].value,c.value);
    assert.equal(restored.user.target,"203");
    assert.equal(Object.keys(restored.items).length,4);
    assert.deepEqual(JSON.parse(restored.items[changes[0].key].value),JSON.parse(value));
    assert.equal(restored.items["note/id1"].value,changes[1].value);
    assert.equal(Object.keys((await b("session")).items).length,1);
    await a("logout",{});
    assert.equal((await a("session")).user,null);
    await a("save",{changes},401);
    assert.equal((await other("session")).user.nickname,"五月");
    const bytes=await readFile(db);
    assert.equal(bytes.includes(credentials.password),false);
    assert.equal(bytes.subarray(0,15).toString(),"SQLite format 3");
  } finally {
    await app.stop();
    await rm(dir,{recursive:true,force:true});
  }
});
