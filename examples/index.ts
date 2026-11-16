import { createHttpBackend } from 'sqlite-minimal-httpvfs';

const pacman = new URL('./pacman.svg', import.meta.url);

(async function main() {
  const httpBackend = createHttpBackend({
    maxPageSize: 4096,
    timeout: 30000
  });
  document.getElementById(`backend-${httpBackend.type}`).hidden = false;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  const workerReady = new Promise((resolve) => {
    worker.onmessage = (ev) => {
      if (ev.data.type === 'ready') resolve(null);
    };
  });
  await workerReady;

  if (httpBackend.type === 'shared') {
    const channel = await httpBackend.createNewChannel();
    worker.postMessage({ httpChannel: channel, httpOptions: httpBackend.options }, [channel.port]);
  }

  // A very simple promiser-like wrapper for the demo
  const db = (type: string, args: Record<string, unknown>) => {
    return new Promise((resolve, reject) => {
      const handler = (ev: MessageEvent) => {
        if (ev.data.type === type + '-result') {
          worker.removeEventListener('message', handler);
          if (ev.data.error) reject(ev.data.error);
          else resolve(ev.data.result);
        } else if (ev.data.type === 'row') {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          if ((args as any).callback) (args as any).callback(ev.data.row);
        }
      };
      worker.addEventListener('message', handler);
      worker.postMessage({ type, ...args });
    });
  };

  const remoteDB = 'https://velivole.b-cdn.net/maptiler-osm-2017-07-03-v3.6.1-europe.mbtiles';

  const elUrl = document.getElementById('input-url') as HTMLInputElement;
  const elSql = document.getElementById('input-sql') as HTMLInputElement;
  const btnGo = document.getElementById('btn-go');
  const btnConf = document.getElementById('btn-config');
  const divResults = document.getElementById('results');
  const divMsg = document.getElementById('msg');

  elUrl.value = remoteDB;
  elSql.value = 'SELECT zoom_level, tile_row, tile_column FROM tiles WHERE zoom_level = 1';

  btnConf.addEventListener('click', async () => {
    divMsg.innerHTML = `<img src="${pacman}">`;
    const msg = await db('config-get', {});
    divMsg.innerHTML = JSON.stringify(msg, null, 4);
    divResults.innerHTML = '';
  });

  for (const ex of Array.from(document.getElementsByClassName('example-sql')))
    ex.addEventListener('click', (el) => {
      elSql.value = (el.target as HTMLDivElement).innerText;
  });

  btnGo.addEventListener('click', async () => {
    divMsg.innerHTML = `<img src="${pacman}">`;
    divResults.innerHTML = `<img id="spinner-results" src="${pacman}">`;
    try {
      const msgOpen = await db('open', {
        filename: 'file:' + encodeURI(elUrl.value),
        vfs: 'http'
      });
      divMsg.innerHTML = JSON.stringify(msgOpen, null, 4);

      const msgExec = await db('exec', {
        sql: elSql.value,
        callback: function (row) {
          if (row.row)
            divResults.innerHTML += `<div>row: ${JSON.stringify(row, null, 4)}</div>`;
          else
            document.getElementById('spinner-results').hidden = true;
        }
      });
      divMsg.innerHTML += JSON.stringify(msgExec, null, 4);

      const msgClose = await db('close', {});
      divMsg.innerHTML += JSON.stringify(msgClose, null, 4);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      if (e.result?.message)
        divMsg.innerHTML = e.result.message;
      else
        divMsg.innerHTML = e.toString();
    }
  });
})();
