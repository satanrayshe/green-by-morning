import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { plugDemo } from '../src/plug.js';

describe('plug', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('full run returns 0 and creates files', async () => {
    const lines: string[] = [];
    const exitCode = await plugDemo(tmpDir, 0, async () => {}, (l) => lines.push(l));
    
    expect(exitCode).toBe(0);
    expect(fs.existsSync(path.join(tmpDir, 'finished'))).toBe(true);
    
    const stepsDone = fs.readFileSync(path.join(tmpDir, 'steps-done.txt'), 'utf8');
    const steps = stepsDone.trim().split('\n');
    expect(steps).toEqual(['pin', 'bite', 'fix', 'check', 'decide']);
  });

  it('second call on same folder says already finished', async () => {
    // Manually ensure directory exists before writing to it
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    fs.writeFileSync(path.join(tmpDir, 'finished'), '');
    const lines: string[] = [];
    const exitCode = await plugDemo(tmpDir, 0, async () => {}, (l) => lines.push(l));
    
    expect(exitCode).toBe(0);
    expect(lines.some(l => l.includes('already finished'))).toBe(true);
  });

  it('PULL THE PLUG: stops mid-way', async () => {
    let callCount = 0;
    const sleep = async () => {
      callCount++;
      if (callCount === 3) throw new Error("plug pulled");
    };
    
    const lines: string[] = [];
    const exitCode1 = await plugDemo(tmpDir, 0, sleep, (l) => lines.push(l));
    
    expect(exitCode1).toBe(1);
    const stepsDone = fs.readFileSync(path.join(tmpDir, 'steps-done.txt'), 'utf8');
    const steps = stepsDone.trim().split('\n');
    expect(steps).toEqual(['pin', 'bite']);
    
    const exitCode2 = await plugDemo(tmpDir, 0, async () => {}, (l) => lines.push(l));
    expect(exitCode2).toBe(0);
    
    const stepsDoneFinal = fs.readFileSync(path.join(tmpDir, 'steps-done.txt'), 'utf8');
    const stepsFinal = stepsDoneFinal.trim().split('\n');
    expect(stepsFinal).toEqual(['pin', 'bite', 'fix', 'check', 'decide']);
  });
});
