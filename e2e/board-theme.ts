import { BASE, assert, boardFen, clickMove, launch } from './helpers';

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const openSettings = async () => {
    await page.getByRole('button', { name: '菜单' }).click();
    await page.getByRole('menuitem', { name: '设置' }).click();
    await page.getByRole('dialog', { name: '设置' }).waitFor();
  };
  const closeSettings = async () => {
    await page.getByRole('button', { name: '关闭设置' }).click();
    await page.getByRole('dialog', { name: '设置' }).waitFor({ state: 'hidden' });
  };
  await page.goto(BASE + '#/profile');
  await openSettings();
  const wood = page.getByRole('button', { name: '木质' });
  const horn = page.getByRole('button', { name: '牛角' });
  const defaultGem = page.getByRole('button', { name: '玛瑙' });
  const defaultPaper = page.getByRole('button', { name: '宣纸' });
  assert(await defaultGem.getAttribute('aria-pressed') === 'true', '玛瑙应为默认样式');
  assert(await defaultPaper.getAttribute('aria-pressed') === 'true', '宣纸应为默认棋盘样式');
  assert(await page.getByText('服务器地址（留空使用默认）').count() === 0, '设置页不应显示服务器地址选项');

  await horn.click();
  assert(await horn.getAttribute('aria-pressed') === 'true', '牛角按钮应显示选中');
  assert(await page.evaluate(() => localStorage.getItem('xq.boardTheme')) === 'horn', '牛角选择应保存');
  const preview = page.locator('.theme-piece-preview.horn');
  assert(await preview.locator('.piece-face').count() === 1, '牛角预览应绘制完整棋子');
  const previewGlyph = await preview.locator('.piece-text path').getAttribute('d');
  await page.screenshot({ path: '/private/tmp/xiangqi-theme-settings.png' });
  await closeSettings();

  await page.goto(BASE + '#/custom');
  const board = page.locator('svg.board');
  assert(await board.getAttribute('data-theme') === 'horn', '对局应使用牛角样式');
  assert(previewGlyph === await board.locator('[data-square="4"] .piece-text path').getAttribute('d'), '预览应复用棋盘黑将字形');
  await board.screenshot({ path: '/private/tmp/xiangqi-horn-desktop.png' });
  const before = await boardFen(page);
  await clickMove(page, 'h2e2');
  assert((await boardFen(page)) !== before, '牛角样式不应妨碍走棋');

  await page.reload();
  assert(await board.getAttribute('data-theme') === 'horn', '重新载入后应保留牛角样式');
  await page.setViewportSize({ width: 390, height: 844 });
  await board.screenshot({ path: '/private/tmp/xiangqi-horn-mobile.png' });

  await openSettings();
  await page.getByRole('button', { name: '木质' }).click();
  const woodPreview = page.locator('.theme-piece-preview.wood');
  assert(await woodPreview.locator('.piece-texture').count() === 1 && await woodPreview.locator('.piece-face').count() === 1, '木质预览应使用木纹材质绘制红帅棋子');
  const woodPreviewGlyph = await woodPreview.locator('.piece-text path').getAttribute('d');
  await page.locator('.settings-modal .card', { hasText: '象棋样式' }).screenshot({ path: '/private/tmp/xiangqi-theme-settings-mobile-wood.png' });
  await closeSettings();
  assert(await board.getAttribute('data-theme') === 'wood', '切回木质应恢复原样式');
  assert(woodPreviewGlyph === await board.locator('[data-square="85"] .piece-text path').getAttribute('d'), '木质预览应复用棋盘红帅字形');
  await board.screenshot({ path: '/private/tmp/xiangqi-wood-desktop.png' });
  const woodAppearance = await board.evaluate((svg) => {
    const piece = svg.querySelector('[data-square="54"]')!;
    const blackPiece = svg.querySelector('[data-square="4"]')!;
    return {
      background: getComputedStyle(svg.querySelector('.board-bg')!).fill,
      faceRadius: piece.querySelector('.piece-face')!.getAttribute('r'),
      ringDisplay: getComputedStyle(piece.querySelector('.piece-ring')!).display,
      glyphTransform: piece.querySelector('.piece-text')!.getAttribute('transform'),
      redText: getComputedStyle(piece.querySelector('.piece-text')!).fill,
      blackText: getComputedStyle(blackPiece.querySelector('.piece-text')!).fill,
      redTexture: piece.querySelector('.piece-texture')?.getAttribute('href'),
      blackTexture: blackPiece.querySelector('.piece-texture')?.getAttribute('href'),
    };
  });
  assert(!!woodAppearance.redTexture && woodAppearance.redTexture === woodAppearance.blackTexture && woodAppearance.ringDisplay === 'none', '木质应使用木纹材质贴图并隐藏内圈');

  await openSettings();
  const jade = page.getByRole('button', { name: '白玉' });
  await jade.click();
  assert(await jade.getAttribute('aria-pressed') === 'true', '白玉按钮应显示选中');
  const jadePreview = page.locator('.theme-piece-preview.jade');
  assert(await jadePreview.locator('.piece-texture').count() === 1 && await jadePreview.locator('.piece-face').count() === 1, '白玉预览应使用白玉材质贴图');
  const jadePreviewGlyph = await jadePreview.locator('.piece-text path').getAttribute('d');
  await closeSettings();
  assert(await board.getAttribute('data-theme') === 'jade', '对局应使用白玉样式');
  assert(jadePreviewGlyph === await board.locator('[data-square="54"] .piece-text path').getAttribute('d'), '白玉预览应复用棋盘红兵字形');
  const jadeAppearance = await board.evaluate((svg) => {
    const piece = svg.querySelector('[data-square="54"]')!;
    const blackPiece = svg.querySelector('[data-square="4"]')!;
    return {
      background: getComputedStyle(svg.querySelector('.board-bg')!).fill,
      faceRadius: piece.querySelector('.piece-face')!.getAttribute('r'),
      ringDisplay: getComputedStyle(piece.querySelector('.piece-ring')!).display,
      glyphTransform: piece.querySelector('.piece-text')!.getAttribute('transform'),
      redText: getComputedStyle(piece.querySelector('.piece-text')!).fill,
      blackText: getComputedStyle(blackPiece.querySelector('.piece-text')!).fill,
      redTexture: piece.querySelector('.piece-texture')?.getAttribute('href'),
      blackTexture: blackPiece.querySelector('.piece-texture')?.getAttribute('href'),
    };
  });
  assert(jadeAppearance.background === woodAppearance.background && jadeAppearance.faceRadius === woodAppearance.faceRadius
    && jadeAppearance.glyphTransform === woodAppearance.glyphTransform
    && jadeAppearance.redText === woodAppearance.redText && jadeAppearance.blackText === woodAppearance.blackText, '白玉应沿用木质棋盘视角、棋子尺寸和文字颜色');
  assert(!!jadeAppearance.redTexture && jadeAppearance.redTexture === jadeAppearance.blackTexture
    && jadeAppearance.redTexture !== woodAppearance.redTexture && jadeAppearance.ringDisplay === 'none', '白玉应使用白玉材质贴图并隐藏内圈');
  await page.setViewportSize({ width: 1100, height: 900 });
  await board.screenshot({ path: '/private/tmp/xiangqi-jade-desktop.png' });
  const jadeBefore = await boardFen(page);
  await clickMove(page, 'h2e2');
  assert(await boardFen(page) !== jadeBefore, '白玉样式不应妨碍走棋');
  await page.reload();
  assert(await board.getAttribute('data-theme') === 'jade', '重新载入后应保留白玉样式');
  await page.setViewportSize({ width: 390, height: 844 });
  await board.screenshot({ path: '/private/tmp/xiangqi-jade-mobile.png' });

  await openSettings();
  const gem = page.getByRole('button', { name: '玛瑙' });
  await gem.click();
  assert(await gem.getAttribute('aria-pressed') === 'true', '玛瑙按钮应显示选中');
  assert(await page.evaluate(() => localStorage.getItem('xq.boardTheme')) === 'gem', '玛瑙选择应保存');
  const gemPreview = page.locator('.theme-piece-preview.gem');
  assert(await gemPreview.locator('.piece-texture').count() === 1 && await gemPreview.locator('.piece-face').count() === 1, '玛瑙预览应使用玛瑙材质贴图');
  const gemPreviewGlyph = await gemPreview.locator('.piece-text path').getAttribute('d');
  await closeSettings();
  assert(await board.getAttribute('data-theme') === 'gem', '对局应使用玛瑙样式');
  assert(gemPreviewGlyph === await board.locator('[data-square="81"] .piece-text path').getAttribute('d'), '玛瑙预览应复用棋盘红车字形');
  const gemAppearance = await board.evaluate((svg) => {
    const redPiece = svg.querySelector('[data-square="54"]')!;
    const blackPiece = svg.querySelector('[data-square="4"]')!;
    return {
      redText: getComputedStyle(redPiece.querySelector('.piece-text')!).fill,
      blackText: getComputedStyle(blackPiece.querySelector('.piece-text')!).fill,
      redTexture: redPiece.querySelector('.piece-texture')?.getAttribute('href'),
      blackTexture: blackPiece.querySelector('.piece-texture')?.getAttribute('href'),
      ringDisplay: getComputedStyle(redPiece.querySelector('.piece-ring')!).display,
    };
  });
  assert(!!gemAppearance.redTexture && !!gemAppearance.blackTexture && gemAppearance.redTexture !== gemAppearance.blackTexture, '玛瑙红黑双方应使用对应的棋子材质');
  assert(gemAppearance.redText === 'rgb(222, 222, 222)' && gemAppearance.blackText === 'rgb(222, 222, 222)', '玛瑙红黑文字应为柔和灰白色');
  assert(gemAppearance.ringDisplay === 'none', '玛瑙应隐藏文字圆圈');
  await page.setViewportSize({ width: 1100, height: 900 });
  await board.screenshot({ path: '/private/tmp/xiangqi-gem-desktop.png' });
  const gemBefore = await boardFen(page);
  await clickMove(page, 'h2e2');
  assert(await boardFen(page) !== gemBefore, '玛瑙样式不应妨碍走棋');
  await page.reload();
  assert(await board.getAttribute('data-theme') === 'gem', '重新载入后应保留玛瑙样式');
  await page.setViewportSize({ width: 390, height: 844 });
  await board.screenshot({ path: '/private/tmp/xiangqi-gem-mobile.png' });
} finally {
  await browser.close();
}
