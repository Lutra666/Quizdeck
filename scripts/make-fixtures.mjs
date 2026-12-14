import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import iconv from 'iconv-lite';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const outDir = path.resolve('fixtures');
fs.mkdirSync(outDir, { recursive: true });

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* ---------- PDF ---------- */
async function makePdf() {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const fontBytes = fs.readFileSync('C:/Windows/Fonts/simhei.ttf');
  const font = await pdfDoc.embedFont(fontBytes, { subset: true });
  const lines = [
    ['Python 基础自测卷（样张）', 16],
    ['一、单项选择题', 12],
    ['1. 在 Python 中，len([1,2,3]) 的结果是？', 11],
    ['A. 2', 11],
    ['B. 3', 11],
    ['C. 4', 11],
    ['D. 报错', 11],
    ['答案：B', 11],
    ['解析：len() 返回序列中元素的个数。', 11],
    ['2. 下列哪个是不可变类型？', 11],
    ['A. list', 11],
    ['B. dict', 11],
    ['C. tuple', 11],
    ['D. set', 11],
    ['答案：C', 11],
    ['解析：tuple 不可变，可哈希。', 11],
    ['二、多项选择题', 12],
    ['3. 以下属于可变类型的有（ ）', 11],
    ['A. list', 11],
    ['B. tuple', 11],
    ['C. dict', 11],
    ['D. set', 11],
    ['答案：ACD', 11],
    ['解析：list/dict/set 都是可变类型。', 11],
    ['三、判断题', 12],
    ['4. Python 中字符串是不可变类型。', 11],
    ['答案：对', 11],
    ['四、填空题', 12],
    ['5. SQL 中去除重复行的关键字是 ____。', 11],
    ['答案：DISTINCT', 11],
    ['解析：使用 SELECT DISTINCT。', 11],
  ];
  let page = pdfDoc.addPage([595, 842]);
  let y = 800;
  for (const [text, size] of lines) {
    if (y < 60) {
      page = pdfDoc.addPage([595, 842]);
      y = 800;
    }
    page.drawText(text, { x: 50, y, size, font, color: rgb(0.1, 0.1, 0.1) });
    y -= size + 10;
  }
  fs.writeFileSync(path.join(outDir, 'sample.pdf'), await pdfDoc.save());
}

/* ---------- DOCX ---------- */
function docxParagraph(text, style = null) {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}

async function makeDocx() {
  const paras = [
    '第一章 SQL 基础',
    '一、单项选择题',
    '1. SQL 中用于去除重复行的关键字是？',
    'A. UNIQUE',
    'B. DISTINCT',
    'C. ONLY',
    'D. FILTER',
    '答案：B',
    '解析：SELECT DISTINCT col FROM table 用于结果去重。',
    '2. WHERE 与 HAVING 的区别是？',
    'A. 没有区别',
    'B. WHERE 在分组前过滤行，HAVING 在分组后过滤聚合结果',
    'C. HAVING 更快',
    'D. WHERE 只能过滤数字',
    '答案：B',
    '二、判断题',
    '3. COUNT(*) 会统计包含 NULL 的总行数。',
    '答案：对',
    '三、填空题',
    '4. 将 NULL 替换为 0 的标准 SQL 函数是 ____。',
    '答案：COALESCE | COALESCE()',
  ];
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras
    .map((p) => docxParagraph(p))
    .join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rels);
  zip.file('word/document.xml', documentXml);
  fs.writeFileSync(path.join(outDir, 'sample.docx'), await zip.generateAsync({ type: 'nodebuffer' }));
}

/* ---------- PPTX ---------- */
function slideXml(lines) {
  const paras = lines.map((l) => `<a:p><a:r><a:t>${esc(l)}</a:t></a:r></a:p>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree><p:sp><p:txBody>${paras}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
}

async function makePptx() {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide1.xml',
    slideXml([
      'PPT 演示题库',
      '一、单选题',
      '1. Python 中定义函数使用哪个关键字？',
      'A. func',
      'B. def',
      'C. function',
      'D. lambda',
      '答案：B',
      '解析：def 用于定义函数。',
      '2. 列表是可变类型吗？',
      'A. 是',
      'B. 否',
      '答案：A',
    ])
  );
  zip.file(
    'ppt/slides/slide2.xml',
    slideXml([
      '二、判断题',
      '3. 字典的键必须是可哈希对象。',
      '答案：对',
      '三、填空题',
      '4. Python 中表示空值的字面量是 ____。',
      '答案：None',
    ])
  );
  fs.writeFileSync(path.join(outDir, 'sample.pptx'), await zip.generateAsync({ type: 'nodebuffer' }));
}

/* ---------- GBK TXT + CSV ---------- */
function makeTxtAndCsv() {
  const gbkText = [
    '1. 在 Python 中，以下哪个是字典类型？',
    'A. []',
    'B. {}',
    'C. ()',
    'D. set()',
    '答案：B',
    '解析：{} 表示字典。',
    '2. 判断题：元组可以修改。',
    '答案：错',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(outDir, 'sample_gbk.txt'), iconv.encode(gbkText, 'gbk'));

  const utf8Text = [
    '一、简答练习',
    '1. HTML 中表示段落的标签是？',
    'A. <p>',
    'B. <div>',
    'C. <span>',
    'D. <br>',
    '答案：A',
    '解析：<p> 表示段落，a < b && b > c 这类符号应原样保留。',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'sample_symbols.txt'), '\uFEFF' + utf8Text, 'utf8');

  const csv = [
    '题型,题目,选项A,选项B,选项C,选项D,正确答案,解析,分类标签',
    '多选,以下属于可变类型的有？,list,tuple,dict,set,"A,C,D",list/dict/set 可变,Python基础',
    '判断,字符串是不可变类型。,正确,错误,,,对,,Python基础',
    '填空,获取列表长度的函数是____。,,,,,len() | len,,Python基础',
    '单选,SQL 去重的关键字是？,UNIQUE,DISTINCT,ONLY,FILTER,B,SELECT DISTINCT 用于去重,SQL查询',
  ].join('\r\n');
  fs.writeFileSync(path.join(outDir, 'custom.csv'), '\uFEFF' + csv, 'utf8');
}

await makePdf();
await makeDocx();
await makePptx();
makeTxtAndCsv();
console.log('fixtures:', fs.readdirSync(outDir).map((f) => `${f}(${fs.statSync(path.join(outDir, f)).size}B)`).join(', '));
