namespace NexmonAgent
{
    public class KeyboardAuditSummary
    {
        public string DeviceId { get; set; }
        public string Hostname { get; set; }
        public string WindowsUser { get; set; }
        public string CorporateApp { get; set; }

        // Eventos de atividade observados, não teclas individuais.
        public long InputActivityEvents { get; set; }

        // Alias de compatibilidade com o painel Nexter e regras do Firestore
        public long KeyPressCount
        {
            get { return InputActivityEvents; }
            set { InputActivityEvents = value; }
        }

        public long AuthorizedFieldEvents { get; set; }

        public double TypingFrequencyPerMin { get; set; }

        public long ActiveSeconds { get; set; }
        public long IdleSeconds { get; set; }

        public long MeasurementErrors { get; set; }

        public string PeriodStartIso { get; set; }
        public string PeriodEndIso { get; set; }
    }
}
