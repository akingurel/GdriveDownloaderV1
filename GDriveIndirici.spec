# -*- mode: python ; coding: utf-8 -*-
# Video İndirici paketleme tanımı:  python -m PyInstaller --noconfirm GDriveIndirici.spec

datas = [
    ('assets/icon.ico', 'assets'),
    ('ui/index.html', 'ui'),
    ('ui/app.css', 'ui'),
    ('ui/app.js', 'ui'),
]

a = Analysis(
    ['gdrive_gui.py'],
    pathex=[],
    binaries=[],
    datas=datas,
    hiddenimports=['media_meta'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['customtkinter', 'tkinter', 'numpy'],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='VideoIndirici',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    icon='assets/icon.ico',
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
