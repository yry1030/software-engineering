import { useState } from "react";
import { KeyRound, LockKeyhole, Phone, ShoppingBag, UserRound } from "lucide-react";
import { UserRole } from "./domain/enums.js";

export default function AuthPage({ service, onSuccess }) {
  const [mode, setMode] = useState("login");
  const [role, setRole] = useState(UserRole.BUYER);
  const [form, setForm] = useState({ username: "buyer", password: "123456", confirm: "", phone: "", inviteCode: "" });
  const [error, setError] = useState("");
  const update = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const submit = (event) => {
    event.preventDefault();
    try {
      if (mode === "register") {
        if (form.password !== form.confirm) throw new Error("两次输入的密码不一致");
        service.register({ ...form, role });
      }
      onSuccess(service.login(form.username, form.password));
    } catch (reason) { setError(reason.message); }
  };
  return <div className="auth-shell">
    <aside className="auth-brand">
      <div className="brand"><span><ShoppingBag /></span><b>青集</b></div>
      <div><p className="eyebrow light">CAMPUS MARKET</p><h1>好物循环，<br />美好不止一次。</h1><p>在熟悉的校园里，让闲置找到新的主人。商品审核、预约管理、线下交易，一站完成。</p></div>
      <small>校园二手交易系统 · 软件工程课程设计</small>
    </aside>
    <main className="auth-card"><div className="auth-inner">
      <p className="eyebrow">WELCOME</p><h2>{mode === "login" ? "欢迎回来" : "创建新账号"}</h2>
      <div className="switch"><button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>登录</button><button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>注册</button></div>
      <form onSubmit={submit}>
        {mode === "register" && <div className="role-tabs">{[[UserRole.BUYER,"买家"],[UserRole.SELLER,"卖家"],[UserRole.ADMIN,"管理员"]].map(([value,label]) => <button type="button" className={role === value ? "active" : ""} key={value} onClick={() => setRole(value)}>{label}</button>)}</div>}
        <label>用户名<div className="input"><UserRound /><input value={form.username} onChange={update("username")} required /></div></label>
        {mode === "register" && <label>联系电话<div className="input"><Phone /><input value={form.phone} onChange={update("phone")} required /></div></label>}
        <label>密码<div className="input"><LockKeyhole /><input type="password" value={form.password} onChange={update("password")} required /></div></label>
        {mode === "register" && <label>确认密码<div className="input"><LockKeyhole /><input type="password" value={form.confirm} onChange={update("confirm")} required /></div></label>}
        {mode === "register" && role === UserRole.ADMIN && <label>一次性邀请码<div className="input"><KeyRound /><input value={form.inviteCode} onChange={update("inviteCode")} required /></div></label>}
        {error && <p className="error">{error}</p>}<button className="primary wide" type="submit">{mode === "login" ? "登录系统" : "注册并登录"}</button>
      </form>
      <div className="demo"><b>演示账号（密码均为 123456）</b><button onClick={() => setForm({ ...form, username: "buyer", password: "123456" })}>buyer 买家</button><button onClick={() => setForm({ ...form, username: "seller", password: "123456" })}>seller 卖家</button><button onClick={() => setForm({ ...form, username: "admin", password: "123456" })}>admin 管理员</button><span>管理员注册邀请码：ADMIN2026</span></div>
    </div></main>
  </div>;
}
