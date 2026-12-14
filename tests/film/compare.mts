import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import type { Browser } from 'playwright';
import { layouts, stills, type Layout } from './record.mts';
import type { Site } from './fixture.mts';

export async function videoDetails(path:string,layout:Layout) {
  const {stdout} = await promisify(execFile)('ffprobe',['-v','error','-count_frames','-select_streams','v:0',
    '-show_entries','stream=codec_name,width,height,nb_read_frames:format=duration','-of','csv=p=0',path],
    {timeout:30000});
  const [codec,width,height,frames,seconds] = stdout.trim().split(/[,\s]+/);
  assert.ok(codec === 'vp9' || codec === 'vp8');
  assert.ok(Number(width) === layout.width && Number(height) === layout.height);
  assert.ok(Number(frames) > 100 && Number(seconds) >= 9.2);
  // A wall clock, count and duration can all look right for a frozen stream.
  // Inspect decoded luminance independently of the page's progress counter.
  const {stdout:bytes} = await promisify(execFile)('ffmpeg',[
    '-v','error','-i',path,'-t','30','-vf','fps=4,scale=48:96,format=gray',
    '-an','-f','rawvideo','pipe:1',
  ],{encoding:'buffer',timeout:30000,maxBuffer:1024*1024});
  const size = 48*96;
  assert.equal(bytes.length % size,0);
  const samples = bytes.length / size;
  const changes = [];
  for (let offset=size; offset<bytes.length; offset+=size) {
    let count = 0;
    for (let pos=offset; pos<offset+size; pos++)
      if (Math.abs(bytes.readUInt8(pos)-bytes.readUInt8(pos-size)) >= 20) count++;
    if (count >= size*.08) changes.push(offset/size);
  }
  assert.ok(samples >= 36 && changes.length >= 4,'Insufficient motion in decoded video');
  return {codec,width:Number(width),height:Number(height),frames:Number(frames),seconds:Number(seconds),samples,changes};
}

export async function compare(browser:Browser,base:Site,head:Site,out:string) {
  const results = [];
  for (const layout of layouts) {
    const {width,height} = layout;
    const before = await stills(browser,base,layout);
    const after = await stills(browser,head,layout);
    assert.deepEqual([...before.keys()],[...after.keys()]);
    for (const run of [before,after]) {
      const unique = new Set([...run.values()].map(data => createHash('sha256').update(data).digest('hex')));
      // Reading holds have one sample each. An unchanging film is not a pass.
      assert.ok(unique.size >= 10, 'Too few distinct frames at '+width);
    }
    for (const [ms,a] of before) {
      const b = after.get(ms);
      assert.ok(b);
      const first = PNG.sync.read(a);
      const second = PNG.sync.read(b);
      for (const image of [first,second]) {
        assert.equal(image.width,width);
        assert.equal(image.height,height);
      }
      const diff = new PNG({width,height});
      const pixels = pixelmatch(first.data,second.data,diff.data,width,height,{threshold:0,includeAA:true});
      const visible = pixelmatch(first.data,second.data,undefined,width,height,{threshold:.1});
      const id = width+'-'+ms;
      if (pixels > 0) {
        await writeFile(join(out,id+'-before.png'),a);
        await writeFile(join(out,id+'-diff.png'),PNG.sync.write(diff));
      }
      // Retain one representative frame per reading hold, trajectory and home
      // for human review even when both builds render the same image.
      await writeFile(join(out,id+'-after.png'),b);
      results.push({id,ms,layout,pixels,visible,ratio:pixels/(width*height)});
    }
  }
  return results;
}
