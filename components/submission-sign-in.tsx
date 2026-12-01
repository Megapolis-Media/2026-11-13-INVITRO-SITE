export default function SubmissionSignIn({onSignIn}:{onSignIn:()=>void}){
 return <div className="broadcast-success">
  <p>Чтобы отправить материал, войдите по коду из письма на рабочую почту.</p>
  <button type="button" data-ui-action="accent" className="button primary" onClick={onSignIn}>Войти в «Мой билет»</button>
 </div>;
}
