"use client";
import React, { Component, type ErrorInfo, type ReactNode } from "react";
export class CassErrorBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError():{failed:boolean}{return {failed:true};}
  componentDidCatch(error:Error,info:ErrorInfo):void{console.error("CASS screen recovered from local data error",error,info.componentStack);}
  render():ReactNode{return this.state.failed?<main className="cass-shell"><section className="cass-empty"><h1>Page needs a refresh</h1><p>A local record could not be displayed. Reload to try again.</p></section></main>:this.props.children;}
}
