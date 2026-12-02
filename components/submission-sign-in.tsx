export default function SubmissionSignIn({onSignIn,message='Чтобы отправить материал, войдите по коду из письма.',buttonLabel='Войти в «Мой билет»',pulse=false}:{onSignIn:()=>void;message?:string;buttonLabel?:string;pulse?:boolean}){
 return <div className="broadcast-success">
  <p>{message}</p>
  <button type="button" data-ui-action="accent" className={pulse?"button primary ticket-cta":"button primary"} onClick={onSignIn}>{buttonLabel}</button>
 </div>;
}
