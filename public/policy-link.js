// Keep custom release URLs intact while directing Dinn's legacy links to Docs.
export function policyLink(value,origin){
 const url=new URL(value,origin);
 if(url.origin===origin&&['/terms','/privacy'].includes(url.pathname))url.pathname='/docs'+url.pathname;
 return url.href;
}
