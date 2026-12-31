import tarfile,zipfile,time
with zipfile.ZipFile('english.zip') as z,tarfile.open('english.tgz','w:gz',format=tarfile.USTAR_FORMAT,compresslevel=4) as t:
 for f in z.infolist():
  info=tarfile.TarInfo('model/'+f.filename.split('/',1)[1]);info.size=f.file_size;info.mtime=1700000000
  if f.is_dir():info.type=tarfile.DIRTYPE;info.mode=0o755
  t.addfile(info,z.open(f))
