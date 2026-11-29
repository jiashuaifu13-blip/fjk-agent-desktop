# 本地音色引擎（GPT-SoVITS）一键安装 — FJK Desktop P3
#
# 目标：在 D 盘搭出一套可被 FJK 「本地音色 · 大肥鱼」直接使用的离线 TTS 运行环境。
# 幂等：已存在的文件会跳过，可以反复执行以补齐缺失的部分。
#
# 用法（普通 PowerShell 即可，不需要管理员）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File voice-local-setup.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File voice-local-setup.ps1 -Root "E:\fjk-voice"
#   powershell -NoProfile -ExecutionPolicy Bypass -File voice-local-setup.ps1 -SkipDeps   # 只补权重/配置
#
# 装完之后的目录结构（FJK 的 local_tts.rs 按这个结构找文件）：
#   <Root>\venv\Scripts\python.exe                  Python 3.10 虚拟环境
#   <Root>\GPT-SoVITS\api_v2.py                     官方 HTTP 推理服务（127.0.0.1:9880）
#   <Root>\config\fjk_tts.yaml                      指向微调权重的配置
#   <Root>\models\da_fei_yu\weights\*.ckpt|*.pth    微调权重（需自行获取，见文末）
#   <Root>\models\da_fei_yu\ref\dafeiyu_ref.wav     参考音频 + prompt.txt
#
# 版权：大肥鱼（da_fei_yu）音色模型为 CC BY-NC 4.0，仅限个人非商业使用，
#       不得随软件分发。本脚本只搭运行环境，不下载模型本体。

param(
    [string]$Root = 'D:\fjk-voice',
    [switch]$SkipDeps
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$mirror = @{
    Hf      = 'https://hf-mirror.com'
    PyPI    = 'https://pypi.tuna.tsinghua.edu.cn/simple'
    Torch   = 'https://mirrors.aliyun.com/pytorch-wheels/cu128'
    GhProxy = 'https://ghfast.top/https://raw.githubusercontent.com'
}

function Write-Step([string]$text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Test-Cmd([string]$name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Get-File([string]$url, [string]$path, [int64]$size = 0) {
    $dir = Split-Path $path -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    if (Test-Path $path) {
        $have = (Get-Item $path).Length
        if ($size -le 0 -or $have -eq $size) { Write-Host "   跳过 $(Split-Path $path -Leaf)"; return }
    }
    Write-Host "   下载 $(Split-Path $path -Leaf)"
    & curl.exe -L --fail --retry 5 --retry-delay 3 --connect-timeout 20 -C - -s -o $path $url
    if ($LASTEXITCODE -ne 0) { throw "下载失败：$url" }
    if ($size -gt 0 -and (Get-Item $path).Length -ne $size) {
        throw "大小不符（期望 $size）：$path"
    }
}

Write-Step "环境检查"
foreach ($need in @('curl.exe', 'git', 'uv')) {
    if (-not (Test-Cmd $need)) { throw "缺少命令：$need（curl 随 Windows 10+ 自带；git/uv 需自行安装）" }
}
if (-not (Test-Path $Root)) { New-Item -ItemType Directory -Path $Root -Force | Out-Null }
$Root = (Resolve-Path $Root).Path
Write-Host "   引擎目录：$Root"
$free = [math]::Round((Get-PSDrive ([System.IO.Path]::GetPathRoot($Root).TrimEnd(':'))).Free / 1GB, 1)
Write-Host "   磁盘剩余：$free GB（完整安装约需 8 GB）"

if (-not $SkipDeps) {
    Write-Step 'Python 3.10（uv 安装到引擎目录，不污染系统）'
    $env:UV_PYTHON_INSTALL_DIR = Join-Path $Root 'python'
    $py = Join-Path $Root 'python\cpython-3.10.22-windows-x86_64-none\python.exe'
    if (-not (Test-Path $py)) {
        & uv python install 3.10 --install-dir (Join-Path $Root 'python')
        if ($LASTEXITCODE -ne 0) { throw 'uv python install 失败' }
    }
    if (-not (Test-Path $py)) { throw "找不到 Python 3.10：$py" }

    Write-Step '虚拟环境'
    $venvPy = Join-Path $Root 'venv\Scripts\python.exe'
    if (-not (Test-Path $venvPy)) {
        & $py -m venv (Join-Path $Root 'venv')
        if ($LASTEXITCODE -ne 0) { throw '创建 venv 失败' }
    }

    Write-Step 'torch 2.8.0 + cu128（约 3.3 GB，装到引擎目录）'
    $wheelDir = Join-Path $Root 'cache\wheels'
    $torchWheel = Join-Path $wheelDir 'torch-2.8.0+cu128-cp310-cp310-win_amd64.whl'
    $audioWheel = Join-Path $wheelDir 'torchaudio-2.8.0+cu128-cp310-cp310-win_amd64.whl'
    Get-File "$($mirror.Torch)/torch-2.8.0%2Bcu128-cp310-cp310-win_amd64.whl" $torchWheel 3461427674
    Get-File "$($mirror.Torch)/torchaudio-2.8.0%2Bcu128-cp310-cp310-win_amd64.whl" $audioWheel 4672929
    & $venvPy -m pip install --no-deps --force-reinstall $torchWheel $audioWheel
    if ($LASTEXITCODE -ne 0) { throw 'torch 安装失败' }

    Write-Step 'GPT-SoVITS 源码'
    $repo = Join-Path $Root 'GPT-SoVITS'
    if (-not (Test-Path (Join-Path $repo 'api_v2.py'))) {
        & git clone --depth 1 https://github.com/RVC-Boss/GPT-SoVITS.git $repo
        if ($LASTEXITCODE -ne 0) { throw 'git clone 失败' }
    } else {
        Write-Host '   已存在，跳过'
    }

    Write-Step 'Python 依赖（清华镜像）'
    & $venvPy -m pip install -q --index-url $mirror.PyPI --upgrade pip setuptools wheel
    & $venvPy -m pip install -q --index-url $mirror.PyPI filelock typing-extensions sympy networkx jinja2 fsspec 'setuptools<81'

    # jieba_fast 没有 cp310 Windows 轮子：注册成 jieba 的等价模块
    $sp = (& $venvPy -c "import sysconfig;print(sysconfig.get_paths()['purelib'])").Trim()
    New-Item -ItemType Directory -Force -Path (Join-Path $sp 'jieba_fast') | Out-Null
    Set-Content -Path (Join-Path $sp 'jieba_fast\__init__.py') -Encoding UTF8 -Value @'
"""jieba_fast compatibility shim (FJK)."""
from jieba import *  # noqa: F401,F403
from jieba import __version__  # noqa: F401
'@
    Set-Content -Path (Join-Path $sp 'jieba_fast\posseg.py') -Encoding UTF8 -Value 'from jieba.posseg import *  # noqa: F401,F403'

    # 日语/韩语/训练相关依赖在中文推理里用不到，跳过可以省 2 GB 编译时间
    $skip = @(
        '--no-binary=opencc', 'pyopenjtalk>=0.4.1', 'g2pk2', 'ko_pron', 'jieba_fast',
        'funasr>=1.3.7', 'modelscope', 'torchaudio', 'tensorboard', 'gradio<5', 'opencc',
        'onnxruntime-gpu; platform_machine == "x86_64" or platform_machine == "AMD64"'
    )
    $req = Join-Path $repo 'requirements.txt'
    $filtered = Join-Path $Root 'cache\requirements.filtered.txt'
    New-Item -ItemType Directory -Force -Path (Split-Path $filtered -Parent) | Out-Null
    Get-Content $req | Where-Object {
        $line = $_.Trim()
        $line -ne '' -and @($skip | Where-Object { $line -eq $_ -or $line.StartsWith($_) }).Count -eq 0
    } | Set-Content -Path $filtered -Encoding ASCII
    & $venvPy -m pip install --index-url $mirror.PyPI -r $filtered
    if ($LASTEXITCODE -ne 0) { throw '依赖安装失败' }

    # pip 会把它当成「可以升级」而换成 PyPI 的 CPU 版，装完必须再压回 cu128
    & $venvPy -m pip install -q --no-deps --force-reinstall $torchWheel $audioWheel
    & $venvPy -m pip install -q --index-url $mirror.PyPI matplotlib pandas soxr resampy imageio-ffmpeg onnxruntime opencc-python-reimplemented 'pydantic<=2.10.6' 'fastapi[standard]>=0.115.2'
    if ($LASTEXITCODE -ne 0) { throw '补充依赖安装失败' }
}

Write-Step '基础权重（BERT / HuBERT / v2 GPT / v2 SoVITS）'
$pretrained = Join-Path $Root 'GPT-SoVITS\GPT_SoVITS\pretrained_models'
$files = @(
    @('chinese-hubert-base/config.json', 1449),
    @('chinese-hubert-base/preprocessor_config.json', 212),
    @('chinese-hubert-base/pytorch_model.bin', 188811417),
    @('chinese-roberta-wwm-ext-large/config.json', 963),
    @('chinese-roberta-wwm-ext-large/tokenizer.json', 268962),
    @('chinese-roberta-wwm-ext-large/pytorch_model.bin', 651225145),
    @('gsv-v2final-pretrained/s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt', 155315150),
    @('gsv-v2final-pretrained/s2G2333k.pth', 106035259)
)
foreach ($item in $files) {
    Get-File "$($mirror.Hf)/lj1995/GPT-SoVITS/resolve/main/$($item[0])" (Join-Path $pretrained ($item[0] -replace '/', '\')) ([int64]$item[1])
}

Write-Step '语言检测模型（fast_langdetect）与 NLTK 语料'
Get-File 'https://dl.fbaipublicfiles.com/fasttext/supervised-models/lid.176.bin' (Join-Path $pretrained 'fast_langdetect\lid.176.bin') 131266198

$nltk = Join-Path $Root 'GPT-SoVITS\runtime\nltk_data'
Get-File "$($mirror.Hf)/datasets/SpicyqSama007/nltk_data/resolve/main/corpora/cmudict.zip" (Join-Path $nltk 'corpora\cmudict.zip') 895792
Get-File "$($mirror.GhProxy)/nltk/nltk_data/gh-pages/packages/taggers/averaged_perceptron_tagger_eng.zip" (Join-Path $nltk 'taggers\averaged_perceptron_tagger_eng.zip') 1539169

$model = Join-Path $Root 'models\da_fei_yu'

Write-Step '音色目录（styles/<id>/ref.wav + prompt.txt）'
$styles = Join-Path $model 'styles'
$legacy = Join-Path $styles 'legacy'
New-Item -ItemType Directory -Force -Path $legacy | Out-Null
if ((Test-Path (Join-Path $model 'ref\dafeiyu_ref.wav')) -and -not (Test-Path (Join-Path $legacy 'ref.wav'))) {
    Copy-Item (Join-Path $model 'ref\dafeiyu_ref.wav') (Join-Path $legacy 'ref.wav')
    Copy-Item (Join-Path $model 'ref\prompt.txt') (Join-Path $legacy 'prompt.txt')
    Set-Content -Path (Join-Path $legacy 'name.txt') -Value '原声参考' -Encoding UTF8 -NoNewline
}
Write-Host "   放新音色：在 $styles\<id> 里放 ref.wav（3-10 秒）+ prompt.txt（逐字一致的文本），FJK 设置页会出现该音色"

Write-Step '推理配置'
$configDir = Join-Path $Root 'config'
New-Item -ItemType Directory -Force -Path $configDir | Out-Null
$yaml = @"
custom:
  bert_base_path: GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large
  cnhuhbert_base_path: GPT_SoVITS/pretrained_models/chinese-hubert-base
  device: cuda
  is_half: true
  t2s_weights_path: $($model -replace '\\', '/')/weights/da_fei_yu-e12.ckpt
  version: v2
  vits_weights_path: $($model -replace '\\', '/')/weights/da_fei_yu_e15_s300.pth
"@
Set-Content -Path (Join-Path $configDir 'fjk_tts.yaml') -Value $yaml -Encoding UTF8

Write-Step '微调权重检查'
$missing = @()
foreach ($w in @('weights\da_fei_yu-e12.ckpt', 'weights\da_fei_yu_e15_s300.pth', 'ref\dafeiyu_ref.wav', 'ref\prompt.txt')) {
    if (-not (Test-Path (Join-Path $model $w))) { $missing += $w }
}
if ($missing.Count -gt 0) {
    Write-Host "   缺少微调文件（需自行获取，放到 $model）：" -ForegroundColor Yellow
    $missing | ForEach-Object { Write-Host "     - $_" -ForegroundColor Yellow }
    Write-Host '   参考：ModelScope 的 da-fei-yu-gpt-sovits 模型包（CC BY-NC 4.0，非商用）' -ForegroundColor Yellow
} else {
    Write-Host '   已齐全'
}

Write-Step '完成'
Write-Host @"
引擎目录：$Root
下一步：
  1) 打开 FJK Desktop → 设置 → 语音朗读 → 选择「本地音色 · 大肥鱼」，确认引擎路径
  2) 点「启动引擎」或直接在消息上点 🔊，首次启动约 20-60 秒
  3) 显卡要求：CUDA 可用时约 8 GB 显存内；没有显卡就把
     $configDir\fjk_tts.yaml 里的 device 改成 cpu、is_half 改成 false（会慢 5-10 倍）
"@
