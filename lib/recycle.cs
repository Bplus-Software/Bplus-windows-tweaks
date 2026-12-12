using System;
using System.Runtime.InteropServices;

// A native Windows shell operation, with no elevation or permanent fallback.
public class BpRecycle {
 [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 public interface Item {}
 [ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 public interface Op {
  void Advise(Sink sink, out uint cookie); void Unadvise(uint cookie); void SetOperationFlags(uint flags);
  void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string s); void SetProgressDialog(IntPtr p);
  void SetProperties(IntPtr p); void SetOwnerWindow(IntPtr hwnd); void ApplyPropertiesToItem(Item i);
  void ApplyPropertiesToItems(IntPtr items); void RenameItem(Item i, [MarshalAs(UnmanagedType.LPWStr)] string n, Sink s);
  void RenameItems(IntPtr items, [MarshalAs(UnmanagedType.LPWStr)] string n);
  void MoveItem(Item i, Item folder, [MarshalAs(UnmanagedType.LPWStr)] string n, Sink s);
  void MoveItems(IntPtr items, Item folder); void CopyItem(Item i, Item folder, [MarshalAs(UnmanagedType.LPWStr)] string n, Sink s);
  void CopyItems(IntPtr items, Item folder); void DeleteItem(Item i, Sink s); void DeleteItems(IntPtr items);
  void NewItem(Item folder, uint at, [MarshalAs(UnmanagedType.LPWStr)] string n, [MarshalAs(UnmanagedType.LPWStr)] string template, Sink s);
  void PerformOperations(); void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
 }
 [Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown), ComVisible(true)]
 public interface Sink {
  [PreserveSig] int StartOperations(); [PreserveSig] int FinishOperations(int hr);
  [PreserveSig] int PreRenameItem(uint f, Item i, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostRenameItem(uint f, Item i, [MarshalAs(UnmanagedType.LPWStr)] string n, int hr, Item j);
  [PreserveSig] int PreMoveItem(uint f, Item i, Item d, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostMoveItem(uint f, Item i, Item d, [MarshalAs(UnmanagedType.LPWStr)] string n, int hr, Item j);
  [PreserveSig] int PreCopyItem(uint f, Item i, Item d, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostCopyItem(uint f, Item i, Item d, [MarshalAs(UnmanagedType.LPWStr)] string n, int hr, Item j);
  [PreserveSig] int PreDeleteItem(uint f, Item i); [PreserveSig] int PostDeleteItem(uint f, Item i, int hr, Item j);
  [PreserveSig] int PreNewItem(uint f, Item d, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostNewItem(uint f, Item d, [MarshalAs(UnmanagedType.LPWStr)] string n, [MarshalAs(UnmanagedType.LPWStr)] string t, uint a, int hr, Item j);
  [PreserveSig] int UpdateProgress(uint t, uint n); [PreserveSig] int ResetTimer(); [PreserveSig] int PauseTimer(); [PreserveSig] int ResumeTimer();
 }
 [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
 public class Guard : Sink {
  const int Abort=unchecked((int)0x80004004);
  public bool Refused, Recorded, Recycled; public int Result, Overall;
  public int StartOperations(){return 0;} public int FinishOperations(int hr){Overall=hr;return 0;}
  public int PreRenameItem(uint f,Item i,string n){return Abort;} public int PostRenameItem(uint f,Item i,string n,int hr,Item j){return Abort;}
  public int PreMoveItem(uint f,Item i,Item d,string n){return Abort;} public int PostMoveItem(uint f,Item i,Item d,string n,int hr,Item j){return Abort;}
  public int PreCopyItem(uint f,Item i,Item d,string n){return Abort;} public int PostCopyItem(uint f,Item i,Item d,string n,int hr,Item j){return Abort;}
  public int PreDeleteItem(uint f,Item i){if((f & 0x80)==0){Refused=true;return Abort;}return 0;}
  public int PostDeleteItem(uint f,Item i,int hr,Item j){Recorded=true;Result=hr;Recycled=hr>=0 && j!=null;return 0;}
  public int PreNewItem(uint f,Item d,string n){return Abort;} public int PostNewItem(uint f,Item d,string n,string t,uint a,int hr,Item j){return Abort;}
  public int UpdateProgress(uint t,uint n){return 0;} public int ResetTimer(){return 0;} public int PauseTimer(){return 0;} public int ResumeTimer(){return 0;}
 }
 [DllImport("shell32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
 static extern int SHCreateItemFromParsingName(string path, IntPtr ctx, ref Guid id, [MarshalAs(UnmanagedType.Interface)] out Item item);
 static string Explain(int hr) {
  uint code=unchecked((uint)hr);
  if(code==0x80070020 || code==0x80070021) return "locked";
  if(code==0x80070005) return "denied";
  return "unconfirmed";
 }
 public static string Run(string path) {
  var g=new Guard(); Op o=null; Item i=null; bool aborted=true; int fault=0;
  try {
   var id=typeof(Item).GUID; Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(path,IntPtr.Zero,ref id,out i));
   o=(Op)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3AD05575-8857-4850-9277-11B85BDB8E09"),true));
   // RECYCLEONDELETE | ADDUNDORECORD | EARLYFAILURE | NOERRORUI | NOCONFIRMMKDIR | SILENT.
   // Deliberately no elevation flag or unconditional "yes" flag.
   o.SetOperationFlags(0x00080000 | 0x20000000 | 0x00100000 | 0x00000400 | 0x00000200 | 0x00000004);
   o.DeleteItem(i,g); o.PerformOperations(); o.GetAnyOperationsAborted(out aborted);
  } catch(Exception e){fault=Marshal.GetHRForException(e);}
  finally { if(o!=null)Marshal.ReleaseComObject(o); if(i!=null)Marshal.ReleaseComObject(i); }
  if(g.Refused) return "notFixed";
  if(fault==0 && !aborted && g.Recorded && g.Recycled && g.Overall>=0) return "recycled";
  if(g.Recorded && g.Result<0) return Explain(g.Result);
  if(g.Overall<0) return Explain(g.Overall);
  return Explain(fault);
 }
}
