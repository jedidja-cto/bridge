"use client";
import React,{Component,useEffect,useState,type ErrorInfo,type ReactNode} from "react";
import { findBridgeSession,type BridgeRole } from "@/lib/roles/session";
export class DashboardErrorBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError():{failed:boolean}{return {failed:true};}
 componentDidCatch(error:Error,info:ErrorInfo):void{console.error("Dashboard recovered from local data error",error,info.componentStack);}
 render():ReactNode{return this.state.failed?<main className="priority-shell"><section className="priority-empty"><h1>Dashboard needs a refresh</h1><p>Reload the page to try again.</p></section></main>:this.props.children;}
}
export function RoleAccess({roles,children}:{roles:readonly BridgeRole[];children:ReactNode}){
 const [role,setRole]=useState<BridgeRole|null|undefined>(undefined);
 useEffect(()=>{setRole(findBridgeSession(window.localStorage)?.role??null);},[]);
 if(role===undefined)return <main className="priority-shell"><p>Checking access…</p></main>;
 if(!role)return <main className="priority-shell"><section className="priority-empty"><h1>Sign in to continue</h1><p>This dashboard requires an authenticated Bridge account. Offline cached data is available after your role is verified.</p></section></main>;
 if(!roles.includes(role))return <main className="priority-shell"><section className="priority-empty"><h1>Dashboard unavailable for this role</h1><p>Your account does not have access to this view.</p></section></main>;
 return children;
}
