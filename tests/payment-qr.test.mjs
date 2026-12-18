import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {encodePaymentQr, renderPaymentQr} from '../dist/vendor/payment-qr.js';

const fixture = 'weixin://wxpay/bizpayurl?pr=fixture-only-not-a-real-payment';
function elements() {
  return {container:{hidden:true},image:{removeAttribute(name){delete this[name];}},instruction:{textContent:''},error:{hidden:true,textContent:''}};
}

test('payment QR creates a self-contained GIF with no remote image service', () => {
  const data = encodePaymentQr(fixture, 'wechat');
  assert.match(data, /^data:image\/gif;base64,/);
  assert.equal(Buffer.from(data.split(',')[1], 'base64').subarray(0,6).toString(), 'GIF87a');
});

test('payment QR rejects unsafe, unsupported, cross-provider and oversized URLs', () => {
  for (const url of ['javascript:alert(1)','https://example.com','weixin://user:pass@wxpay/bizpayurl','weixin://other-host/test',fixture+'\n',fixture+'a'.repeat(1024)]) {
    assert.throws(() => encodePaymentQr(url, 'wechat'));
  }
  assert.throws(() => encodePaymentQr(fixture, 'alipay'));
  assert.throws(() => encodePaymentQr('https://example.com', 'test'));
});

test('test, paid, expired and review orders cannot retain a payable QR image', () => {
  for (const status of ['paid','expired','cancelled','review_required','simulated']) {
    const view = elements();
    renderPaymentQr(view,{url:fixture,provider:'wechat',status:'pending'});
    assert.equal(view.container.hidden,false);
    renderPaymentQr(view,{url:fixture,provider:'wechat',status});
    assert.equal(view.container.hidden,true);
    assert.equal(view.image.src,undefined);
  }
  const view = elements();
  renderPaymentQr(view,{url:fixture,provider:'test',status:'pending'});
  assert.equal(view.image.src,undefined);
});

test('missing QR during reconciliation is quiet; encoding failure has an honest error', () => {
  const view = elements();
  renderPaymentQr(view,{provider:'wechat',status:'pending'});
  assert.equal(view.container.hidden,true);
  assert.equal(view.error.hidden,true);
  renderPaymentQr(view,{url:'javascript:alert(1)',provider:'wechat',status:'pending'});
  assert.equal(view.container.hidden,true);
  assert.equal(view.image.src,undefined);
  assert.equal(view.error.hidden,false);
  assert.match(view.error.textContent,/未确认付款前不会开通会员/);
});

// Opt in on macOS for an independent scanner round-trip. It needs the OS Vision
// framework, whose image processing is restricted in the default tool sandbox.
test('macOS Vision independently decodes the fixture payment QR', {
  skip:process.platform !== 'darwin' || process.env.VERIFY_QR_WITH_VISION !== '1'
}, () => {
  const dir = mkdtempSync(join(tmpdir(),'danzai-qr-test-'));
  try {
    const script = join(dir,'decode.swift');
    const image = join(dir,'fixture.gif');
    writeFileSync(image,Buffer.from(encodePaymentQr(fixture,'wechat').split(',')[1],'base64'));
    writeFileSync(script,`import Foundation
import Vision
import ImageIO
let fileURL = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fatalError("invalid fixture") }
let request = VNDetectBarcodesRequest()
request.symbologies = [.qr]
request.revision = VNDetectBarcodesRequestRevision1
request.usesCPUOnly = true
try VNImageRequestHandler(cgImage: image).perform([request])
for observation in request.results ?? [] { if let payload = observation.payloadStringValue { print(payload) } }
`);
    const result = spawnSync('/usr/bin/swift',['-module-cache-path',join(dir,'cache'),script,image],{encoding:'utf8',timeout:60000});
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout.trim(),fixture);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
